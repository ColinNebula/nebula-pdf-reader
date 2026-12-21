import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFRef, PDFStream, type PDFObject } from 'pdf-lib';

// Thrown when a PDF needs a password to open, or the one supplied was wrong.
export class PasswordRequired extends Error {
  constructor() {
    super('This PDF is password-protected.');
  }
}
export class IncorrectPassword extends Error {
  constructor() {
    super('Incorrect password.');
  }
}

// pdf-lib only edits unencrypted files, so encrypted PDFs are decrypted once
// when opened and edited as plain documents. Protection is re-applied on
// export (see encryptBytes).
export interface OpenedPdf {
  bytes: Uint8Array;
  // The password the user had to enter (null if the file wasn't protected, or
  // opens without one and only carries permission flags).
  password: string | null;
}

// The decrypted copy keeps stale objects from the original file (including
// the old /Encrypt dictionary), which would make it look encrypted again.
// Remove everything that isn't reachable from the document root.
function dropUnreachable(doc: PDFDocument) {
  const ctx = doc.context;
  const seen = new Set<string>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const root of [t.Root, t.Info, t.ID]) if (root) stack.push(root);
  while (stack.length) {
    const obj = stack.pop()!;
    if (obj instanceof PDFRef) {
      if (seen.has(obj.tag)) continue;
      seen.add(obj.tag);
      const target = ctx.lookup(obj);
      if (target) stack.push(target);
    } else if (obj instanceof PDFDict) {
      for (const [, v] of obj.entries()) stack.push(v);
    } else if (obj instanceof PDFArray) {
      for (const v of obj.asArray()) stack.push(v);
    } else if (obj instanceof PDFStream) {
      stack.push(obj.dict);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

// pdf-lib reports these as "NEEDS PASSWORD" (empty password tried) and "Password incorrect".
const isPasswordError = (e: unknown) => e instanceof Error && /password/i.test(e.message);

// Opens `bytes`, decrypting if needed. Files that open with an empty password
// (restrictions only) are decrypted silently. Throws PasswordRequired /
// IncorrectPassword when a password is needed.
export async function openPdf(bytes: Uint8Array, password?: string): Promise<OpenedPdf> {
  if (password === undefined) {
    try {
      await PDFDocument.load(bytes, { updateMetadata: false });
      return { bytes, password: null };
    } catch (e) {
      if (!(e instanceof EncryptedPDFError)) throw e;
    }
  }
  try {
    const doc = await PDFDocument.load(bytes, { password: password ?? '', updateMetadata: false });
    dropUnreachable(doc);
    return { bytes: await doc.save(), password: password ? password : null };
  } catch (e) {
    if (isPasswordError(e)) throw password === undefined ? new PasswordRequired() : new IncorrectPassword();
    throw e;
  }
}

// Encrypts with AES-256. The same password is used to open and as the owner
// password, so anyone who can open the file can also edit it.
export async function encryptBytes(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.encrypt({ userPassword: password, ownerPassword: password, algorithm: 'AES-256' });
  return doc.save();
}
