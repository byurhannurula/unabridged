import { useEffect, useState } from 'react';
import { api, useResource, type Stats } from '../api.ts';
import { Empty, RelTime } from '../components/ui.tsx';

type RuleList = { custom: string[]; standard: string[]; status: Stats['rules'] };
type Selected = { source: 'custom' | 'standard'; name: string } | null;

export function Rules() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const { data, reload } = useResource<RuleList>(`/rules?q=${encodeURIComponent(debounced)}`);
  const [selected, setSelected] = useState<Selected>(null);
  const [body, setBody] = useState('');
  const [newName, setNewName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!selected) return;
    setMessage(null);
    void api<{ body: string }>(`/rules/${selected.source}/${selected.name}`).then((r) => setBody(r.body));
  }, [selected]);

  const save = async (name: string) => {
    await api(`/rules/custom/${name}`, { method: 'PUT', json: { body } });
    setMessage(`Saved custom rule ${name}.`);
    setSelected({ source: 'custom', name });
    await reload();
  };

  const remove = async (name: string) => {
    await api(`/rules/custom/${name}`, { method: 'DELETE' });
    setMessage(`Deleted custom rule ${name}. The standard rule applies again, if there is one.`);
    setSelected(null);
    await reload();
  };

  const updateStandard = async () => {
    setUpdating(true);
    try {
      const r = await api<{ files: number }>('/rules/update', { method: 'POST' });
      setMessage(`Downloaded ${r.files} standard rules.`);
      await reload();
    } catch (caught) {
      setMessage((caught as Error).message);
    } finally {
      setUpdating(false);
    }
  };

  const status = data?.status;

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Site rules</h1>
          <p className="lede">
            Rules tell the extractor where the article is on a site. {status ? `${status.files.toLocaleString()} standard rules from ftr-site-config` : 'Standard rules'}
            {status?.updatedAt ? (
              <>
                , updated <RelTime at={status.updatedAt} />
              </>
            ) : null}
            . Custom rules win over standard ones.
          </p>
          {status?.error && <p className="text-error">Last update failed: {status.error}</p>}
        </div>
        <button type="button" className="button" onClick={updateStandard} disabled={updating}>
          {updating ? 'Downloading…' : 'Update standard rules'}
        </button>
      </header>

      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}

      <div className="rules">
        <aside className="rules-list">
          <input className="search" type="search" placeholder="Search by site, like arstechnica" aria-label="Search rules" value={query} onChange={(e) => setQuery(e.target.value)} />
          <h2 className="list-title">Custom {data?.custom.length ?? 0}</h2>
          {data?.custom.length ? (
            <ul>
              {data.custom.map((name) => (
                <li key={name}>
                  <button type="button" aria-current={selected?.source === 'custom' && selected.name === name} onClick={() => setSelected({ source: 'custom', name })}>
                    {name.replace(/\.txt$/, '')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="small muted">No custom rules yet.</p>
          )}
          <h2 className="list-title">Standard {data?.standard.length === 300 ? '300+' : (data?.standard.length ?? 0)}</h2>
          <ul>
            {data?.standard.map((name) => (
              <li key={name}>
                <button type="button" aria-current={selected?.source === 'standard' && selected.name === name} onClick={() => setSelected({ source: 'standard', name })}>
                  {name.replace(/\.txt$/, '')}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="rules-editor">
          {!selected ? (
            <Empty title="Pick a rule, or start a new one">
              <div className="new-rule">
                <label className="field">
                  <span className="field-label">File name for a new custom rule</span>
                  <input placeholder="example.com.txt" value={newName} onChange={(e) => setNewName(e.target.value)} />
                </label>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={!/^[a-z0-9.\-_]+\.txt$/i.test(newName)}
                  onClick={() => {
                    setBody('# Article body\nbody: //article\n');
                    setSelected({ source: 'custom', name: newName });
                  }}
                >
                  Start rule
                </button>
              </div>
            </Empty>
          ) : (
            <>
              <div className="rule-editor-head">
                <h2>
                  {selected.name} <span className="muted small">{selected.source === 'custom' ? 'custom' : 'standard, read-only'}</span>
                </h2>
              </div>
              <textarea spellCheck={false} value={body} onChange={(e) => setBody(e.target.value)} readOnly={selected.source === 'standard'} rows={24} aria-label="Rule text" />
              <div className="actions">
                {selected.source === 'standard' ? (
                  <button type="button" className="button button-primary" onClick={() => save(selected.name)}>
                    Copy to custom and edit
                  </button>
                ) : (
                  <>
                    <button type="button" className="button button-primary" onClick={() => save(selected.name)}>
                      Save rule
                    </button>
                    <button type="button" className="button button-quiet" onClick={() => remove(selected.name)}>
                      Delete custom rule
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
