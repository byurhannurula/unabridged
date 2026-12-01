import type { FeedOptions, LinkMode } from '../api.ts';

/** The per-feed output options, shared by the add and settings forms. */
export function FeedOptionsFields({ value, onChange }: { value: FeedOptions; onChange: (next: FeedOptions) => void }) {
  const set = <K extends keyof FeedOptions>(key: K, next: FeedOptions[K]) => onChange({ ...value, [key]: next });
  return (
    <>
      <div className="field-row">
        <label className="field">
          <span className="field-label">Articles per fetch</span>
          <input
            type="number"
            min={1}
            max={100}
            value={value.max}
            onChange={(e) => set('max', Number(e.target.value) || 10)}
          />
        </label>
        <label className="field">
          <span className="field-label">Links in articles</span>
          <select value={value.links} onChange={(e) => set('links', e.target.value as LinkMode)}>
            <option value="preserve">Keep links</option>
            <option value="footnotes">Move to footnotes</option>
            <option value="remove">Remove links</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={value.exclude} onChange={(e) => set('exclude', e.target.checked)} />
        Leave out articles when full text cannot be found
      </label>
      <label className="check">
        <input type="checkbox" checked={value.summary} onChange={(e) => set('summary', e.target.checked)} />
        Keep the short excerpt as the item description
      </label>
    </>
  );
}
