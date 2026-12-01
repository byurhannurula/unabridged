import { CircleCheck, CircleX, CopyPlus, Download, FlaskConical, Plus, Save, Trash2 } from 'lucide-react';
import { useDeferredValue, useState, type FormEvent } from 'react';
import { api, useResource, type ExtractResult, type Method, type Stats } from '../api.ts';
import { ExtractionReport } from '../components/ExtractionReport.tsx';
import { Empty, MethodTag, RelTime } from '../components/ui.tsx';
import { useAction } from '../hooks.ts';

type RuleList = { custom: string[]; standard: string[]; status: Stats['rules'] };
type TestResult = {
  url: string;
  contains: string[];
  passed: boolean;
  method: string;
  words: number;
  missing: string[];
  error: string | null;
};
type Source = 'custom' | 'standard';
type Selected = { source: Source; name: string };

const NEW_RULE = '# Article body\nbody: //article\n';
const VALID_NAME = /^[a-z0-9.\-_]+\.txt$/i;
const TEST_URL = /^\s*test_url:\s*(\S+)/gm;

function RuleButtons({
  names,
  source,
  selected,
  onSelect,
}: {
  names: string[];
  source: Source;
  selected: Selected | null;
  onSelect: (s: Selected) => void;
}) {
  return (
    <ul>
      {names.map((name) => (
        <li key={name}>
          <button
            type="button"
            aria-current={selected?.source === source && selected.name === name}
            onClick={() => onSelect({ source, name })}
          >
            {name.replace(/\.txt$/, '')}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Rules() {
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim());
  const { data, reload } = useResource<RuleList>(`/rules?q=${encodeURIComponent(search)}`);
  const [selected, setSelected] = useState<Selected | null>(null);
  // An edited draft belongs to one file; switching files drops it.
  const [draft, setDraft] = useState<{ key: string; text: string } | null>(null);
  const [newName, setNewName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const action = useAction();

  const key = selected ? `${selected.source}/${selected.name}` : null;
  const loaded = useResource<{ body: string }>(key && draft?.key !== key ? `/rules/${key}` : null);
  const body = draft?.key === key ? draft.text : (loaded.data?.body ?? '');

  const [tests, setTests] = useState<{ key: string; results: TestResult[] } | null>(null);
  const [pageUrl, setPageUrl] = useState('');
  const [pageTest, setPageTest] = useState<{ key: string; result: ExtractResult } | null>(null);
  const testUrls = [...body.matchAll(TEST_URL)].map((m) => m[1]);

  // Runs the text in the editor, saved or not, so a change can be checked before it is saved.
  const testOnPage = (event: FormEvent) => {
    event.preventDefault();
    const url = pageUrl.trim() || testUrls[0];
    if (!url) return;
    action.run('page', async () => {
      const result = await api<ExtractResult>('/extract', { method: 'POST', json: { url, rules: body } });
      setPageTest({ key: key ?? '', result });
    });
  };

  const select = (next: Selected) => {
    setDraft(null);
    setConfirmDelete(false);
    setTests(null);
    setPageTest(null);
    setPageUrl('');
    setSelected(next);
  };

  const runTests = () =>
    action.run('test', async () => {
      const results = await api<TestResult[]>('/rules/test', { method: 'POST', json: { body } });
      setTests({ key: key ?? '', results });
      if (!results.length) return 'This rule has no test_url lines to check.';
      const passed = results.filter((r) => r.passed).length;
      return `${passed} of ${results.length} test pages passed.`;
    });

  const save = (name: string) =>
    action.run('save', async () => {
      await api(`/rules/custom/${name}`, { method: 'PUT', json: { body } });
      setSelected({ source: 'custom', name });
      setDraft({ key: `custom/${name}`, text: body });
      reload();
      return `Saved custom rule ${name}.`;
    });

  const remove = (name: string) =>
    action.run('delete', async () => {
      await api(`/rules/custom/${name}`, { method: 'DELETE' });
      setSelected(null);
      setConfirmDelete(false);
      reload();
      return `Deleted custom rule ${name}. The standard rule applies again, if there is one.`;
    });

  const updateStandard = () =>
    action.run('update', async () => {
      const r = await api<{ files: number }>('/rules/update', { method: 'POST' });
      reload();
      return `Downloaded ${r.files} standard rules.`;
    });

  const status = data?.status;

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Site rules</h1>
          <p className="lede">
            Rules tell the extractor where the article is on a site.{' '}
            {status ? `${status.files.toLocaleString()} standard rules from ftr-site-config` : 'Standard rules'}
            {status?.updatedAt ? (
              <>
                , updated <RelTime at={status.updatedAt} />
              </>
            ) : null}
            . Custom rules win over standard ones.
          </p>
          {status?.error && <p className="text-error">Last update failed: {status.error}</p>}
        </div>
        <button type="button" className="button" onClick={updateStandard} disabled={action.busy !== null}>
          <Download aria-hidden />
          {action.busy === 'update' ? 'Downloading…' : 'Update standard rules'}
        </button>
      </header>

      <div className="rules">
        <aside className="rules-list">
          <input
            className="search"
            type="search"
            placeholder="Search by site, like arstechnica"
            aria-label="Search rules"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <h2 className="list-title">Custom {data?.custom.length ?? 0}</h2>
          {data?.custom.length ? (
            <RuleButtons names={data.custom} source="custom" selected={selected} onSelect={select} />
          ) : (
            <p className="small muted">No custom rules yet.</p>
          )}
          <h2 className="list-title">
            Standard {data?.standard.length === 300 ? '300+' : (data?.standard.length ?? 0)}
          </h2>
          <RuleButtons names={data?.standard ?? []} source="standard" selected={selected} onSelect={select} />
        </aside>

        <div className="rules-editor">
          {!selected || !key ? (
            <Empty title="Pick a rule, or start a new one">
              <div className="new-rule">
                <label className="field">
                  <span className="field-label">File name for a new custom rule</span>
                  <input placeholder="example.com.txt" value={newName} onChange={(e) => setNewName(e.target.value)} />
                </label>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={!VALID_NAME.test(newName)}
                  onClick={() => {
                    select({ source: 'custom', name: newName });
                    setDraft({ key: `custom/${newName}`, text: NEW_RULE });
                  }}
                >
                  <Plus aria-hidden />
                  Start rule
                </button>
              </div>
            </Empty>
          ) : (
            <>
              <div className="rule-editor-head">
                <h2>
                  {selected.name}{' '}
                  <span className="muted small">{selected.source === 'custom' ? 'custom' : 'standard, read-only'}</span>
                </h2>
              </div>
              <textarea
                spellCheck={false}
                value={body}
                onChange={(e) => setDraft({ key, text: e.target.value })}
                readOnly={selected.source === 'standard'}
                rows={24}
                aria-label="Rule text"
              />
              <div className="actions">
                {selected.source === 'standard' ? (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={action.busy !== null}
                    onClick={() => save(selected.name)}
                  >
                    <CopyPlus aria-hidden />
                    Copy to custom and edit
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={action.busy !== null}
                      onClick={() => save(selected.name)}
                    >
                      <Save aria-hidden />
                      {action.busy === 'save' ? 'Saving…' : 'Save rule'}
                    </button>
                    {confirmDelete ? (
                      <span className="actions">
                        Delete this rule?
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={action.busy !== null}
                          onClick={() => remove(selected.name)}
                        >
                          <Trash2 aria-hidden />
                          {action.busy === 'delete' ? 'Deleting…' : 'Delete'}
                        </button>
                        <button type="button" className="button button-quiet" onClick={() => setConfirmDelete(false)}>
                          Keep it
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="button button-quiet button-destructive"
                        disabled={action.busy !== null}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 aria-hidden />
                        Delete custom rule…
                      </button>
                    )}
                  </>
                )}
                {testUrls.length > 0 && (
                  <button type="button" className="button" disabled={action.busy !== null} onClick={runTests}>
                    <CircleCheck aria-hidden />
                    {action.busy === 'test' ? 'Checking…' : `Run ${testUrls.length} test_url checks`}
                  </button>
                )}
              </div>
              <form className="field rule-page-test" onSubmit={testOnPage}>
                <span className="field-label">Test this rule on an article</span>
                <div className="copy-row">
                  <input
                    type="url"
                    value={pageUrl}
                    onChange={(e) => setPageUrl(e.target.value)}
                    placeholder={
                      testUrls[0] ?? `https://${selected.name.replace(/\.txt$/, '').replace(/^\./, '')}/an-article`
                    }
                    aria-label="Article address"
                  />
                  <button
                    type="submit"
                    className="button"
                    disabled={action.busy !== null || (!pageUrl.trim() && !testUrls[0])}
                  >
                    <FlaskConical aria-hidden />
                    {action.busy === 'page' ? 'Testing…' : 'Test'}
                  </button>
                </div>
                <span className="small muted">Uses the text above, so you can test a change before you save it.</span>
              </form>
              {pageTest?.key === key && (
                <div className="tester-result">
                  <ExtractionReport result={pageTest.result} />
                </div>
              )}
              {tests?.key === key && tests.results.length > 0 && (
                <ul className="rule-tests">
                  {tests.results.map((t) => (
                    <li key={t.url} className={t.passed ? 'rule-test rule-test-pass' : 'rule-test rule-test-fail'}>
                      {t.passed ? <CircleCheck aria-hidden size={18} /> : <CircleX aria-hidden size={18} />}
                      <div>
                        <strong>{t.passed ? 'Passed' : 'Failed'}</strong>{' '}
                        <a href={t.url} target="_blank" rel="noreferrer" className="break">
                          {t.url}
                        </a>
                        <div className="small muted">
                          {t.words.toLocaleString()} words, <MethodTag method={t.method as Method} />
                          {t.error && <span className="text-error"> {t.error}</span>}
                          {t.missing.length > 0 && (
                            <span className="text-error"> Missing: “{t.missing.join('”, “')}”</span>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
