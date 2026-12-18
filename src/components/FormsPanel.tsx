import { useEffect, useState } from 'react';
import { readFormFields, type FormFieldInfo, type FormValues } from '../pdf/edit';

interface Props {
  bytes: Uint8Array;
  onApply: (values: FormValues) => void;
}

export default function FormsPanel({ bytes, onApply }: Props) {
  const [fields, setFields] = useState<FormFieldInfo[] | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setFields(null);
    setValues({});
    readFormFields(bytes)
      .then((f) => !cancelled && (setFields(f), setError('')))
      .catch((e) => !cancelled && (setFields([]), setError(String(e.message ?? e))));
    return () => {
      cancelled = true;
    };
  }, [bytes]);

  if (!fields) return <p className="hint">Reading form fields…</p>;
  if (!fields.length) return <p className="hint">{error || 'This PDF has no fillable form fields.'}</p>;

  const dirty = Object.keys(values).length > 0;
  const set = (name: string, v: string | boolean) => setValues((p) => ({ ...p, [name]: v }));

  return (
    <div className="forms">
      {fields.map((f) => {
        const v = f.name in values ? values[f.name] : f.value;
        return (
          <label key={f.name} className={f.kind === 'checkbox' ? 'check' : ''}>
            <span>{f.name}</span>
            {f.kind === 'text' && (
              <input disabled={f.readOnly} value={String(v)} onChange={(e) => set(f.name, e.target.value)} />
            )}
            {f.kind === 'checkbox' && (
              <input type="checkbox" disabled={f.readOnly} checked={!!v} onChange={(e) => set(f.name, e.target.checked)} />
            )}
            {(f.kind === 'dropdown' || f.kind === 'radio' || f.kind === 'list') && (
              <select disabled={f.readOnly} value={String(v)} onChange={(e) => set(f.name, e.target.value)}>
                <option value="">—</option>
                {f.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            )}
          </label>
        );
      })}
      <button className="primary" disabled={!dirty} onClick={() => onApply(values)}>
        Apply form changes
      </button>
    </div>
  );
}
