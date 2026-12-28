import { templates, templateDraft } from './templates';
import type { DraftForm } from './draftStorage';

/** Applying a template remains an explicit parent action: the parent can ask
 * before replacing an unsaved draft and must avoid autosaving edited notes. */
export function TemplatesPanel({ onPick }: { onPick: (draft: DraftForm) => void }) {
  return (
    <details className="rounded border p-3">
      <summary className="cursor-pointer font-semibold">Writing templates · {templates.length}</summary>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        Start with a blank note or a Markdown outline. Templates contain only headings and empty prompts.
        Choosing one prepares the editor; it does not publish a note.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map(template => (
          <article key={template.id} className="flex min-w-0 flex-col gap-2 rounded border p-3">
            <h4 className="font-semibold">{template.label}</h4>
            <p className="flex-1 text-sm text-slate-500 dark:text-slate-400">{template.description}</p>
            {template.id !== 'blank' && (
              <details className="text-sm">
                <summary className="cursor-pointer text-slate-600 dark:text-slate-300">Preview outline</summary>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-100 p-2 text-xs dark:bg-slate-900">
                  {template.draft.content}
                </pre>
              </details>
            )}
            <button type="button" className="mt-auto rounded border px-3 py-2 text-sm hover:bg-slate-100 focus-visible:ring-2 dark:hover:bg-slate-900"
              onClick={() => { const draft = templateDraft(template.id); if (draft) onPick(draft); }}>
              Use {template.label.toLowerCase()}
            </button>
          </article>
        ))}
      </div>
    </details>
  );
}
