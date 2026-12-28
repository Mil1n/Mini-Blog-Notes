import { emptyDraft, type DraftForm } from './draftStorage';

type Template = {
  id: string;
  label: string;
  description: string;
  draft: Readonly<DraftForm>;
};

export const templates: readonly Readonly<Template>[] = Object.freeze([
  {
    id: 'blank', label: 'Blank note', description: 'Start with an empty editor.',
    draft: emptyDraft,
  },
  {
    id: 'work', label: 'Work note', description: 'Priorities, progress, blockers and next steps.',
    draft: {
      title: 'Work note', category: 'work', tags: 'work', folderId: null,
      content: '## Objective\n\n\n## Priorities\n\n- [ ] \n\n## Progress\n\n- \n\n## Blockers / questions\n\n- \n\n## Next steps\n\n- [ ] \n',
    },
  },
  {
    id: 'study', label: 'Study notes', description: 'Capture concepts, examples and review questions.',
    draft: {
      title: 'Study notes', category: 'study', tags: 'study', folderId: null,
      content: '## Topic\n\n\n## Key concepts\n\n- \n\n## Example / exercise\n\n\n## Questions to revisit\n\n- \n\n## Summary in my own words\n\n\n## Review checklist\n\n- [ ] \n',
    },
  },
  {
    id: 'project', label: 'Project brief', description: 'Define scope, milestones, decisions and open issues.',
    draft: {
      title: 'Project brief', category: 'project', tags: 'project', folderId: null,
      content: '## Goal\n\n\n## Scope\n\n- In scope:\n- Out of scope:\n\n## Milestones\n\n- [ ] \n\n## Decisions\n\n- \n\n## Risks / open questions\n\n- \n\n## Next action\n\n- [ ] \n',
    },
  },
  {
    id: 'journal', label: 'Personal journal', description: 'A private reflection with room for thoughts and tomorrow.',
    draft: {
      title: 'Journal entry', category: 'journal', tags: 'journal', folderId: null,
      content: '## Date\n\n\n## Highlights\n\n- \n\n## Thoughts & feelings\n\n\n## What I learned\n\n\n## Tomorrow\n\n- \n',
    },
  },
  {
    id: 'meeting', label: 'Meeting notes', description: 'Agenda, decisions, action items and follow-up.',
    draft: {
      title: 'Meeting notes', category: 'meeting', tags: 'meeting', folderId: null,
      content: '## Meeting / date\n\n\n## Agenda\n\n- \n\n## Discussion\n\n- \n\n## Decisions\n\n- \n\n## Action items\n\n| Action | Owner | Due |\n| --- | --- | --- |\n|  |  |  |\n\n## Follow-up\n\n- \n',
    },
  },
].map(template => Object.freeze({ ...template, draft: Object.freeze({ ...template.draft }) })));

export function templateDraft(id: string): DraftForm | null {
  const template = templates.find(item => item.id === id);
  return template ? { ...template.draft } : null;
}
