// jira:adminPage: privacy setting, the practice project, and what Unlatch reads.

import Button from '@atlaskit/button/new';
import EmptyState from '@atlaskit/empty-state';
import Lozenge from '@atlaskit/lozenge';
import { RadioGroup } from '@atlaskit/radio';
import Spinner from '@atlaskit/spinner';
import { useEffect, useState } from 'react';
import type { Host, UnlatchApi } from '../api/types';
import { PracticeCard } from '../components/PracticeCard';
import { Flags, useFlagList } from '../components/Flags';
import { Icon, Logo } from '../components/Glyphs';
import { useColorMode } from '../lib/useColorMode';

export function AdminPage({ api, host }: { api: UnlatchApi; host: Host }) {
  const mode = useColorMode();
  const { flags, add, dismiss } = useFlagList();
  const [saved, setSaved] = useState<boolean | null>(null);
  const [choice, setChoice] = useState<'roles' | 'names'>('roles');
  const [admin, setAdmin] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then((r) => {
      if (!r.ok) { setError(`Unlatch couldn’t read its settings: ${r.error.message}`); setSaved(false); return; }
      setAdmin(r.isAdmin);
      setSaved(r.settings.showNames);
      setChoice(r.settings.showNames ? 'names' : 'roles');
    });
  }, [api]);

  const save = async () => {
    setSaving(true);
    setError(null);
    const showNames = choice === 'names';
    const r = await api.saveSettings({ showNames });
    setSaving(false);
    if (!r.ok) { setError(`Jira didn’t save the setting: ${r.error.message}`); return; }
    setSaved(showNames);
    add(showNames ? 'Saved. People now see who in a project role can make a move.' : 'Saved. People see role and group names only.');
  };

  if (!admin) {
    return <div className="page admin"><EmptyState header="Only Jira admins can change Unlatch settings" description="Ask your Jira admin if you think something here should change." /></div>;
  }

  const dirty = saved !== null && (choice === 'names') !== saved;

  return (
    <div className="page admin">
      <header className="page-head">
        <Logo size={32} dark={mode === 'dark'} />
        <div>
          <h1>Unlatch settings</h1>
          <p className="page-sub">Applies to every project on this site.</p>
        </div>
      </header>
      <div className="stack">
        <section className="card">
          <h2 id="privacy-h">What people see when a move is blocked</h2>
          {saved === null ? (
            <p className="running" role="status"><Spinner size="small" label="" /> Loading the setting…</p>
          ) : (
            <>
              <div className="radios">
                <RadioGroup
                  name="privacy"
                  aria-labelledby="privacy-h"
                  value={choice}
                  onChange={(e) => setChoice(e.target.value as 'roles' | 'names')}
                  options={[
                    {
                      name: 'privacy', value: 'roles',
                      label: (
                        <span>
                          <span className="radio-title">Roles and groups only</span> <Lozenge>Default</Lozenge>
                          <span className="radio-help">People see “Ask Finance approvers”. Unlatch never shows who is in a role or group.</span>
                        </span>
                      ),
                    },
                    {
                      name: 'privacy', value: 'names',
                      label: (
                        <span>
                          <span className="radio-title">Roles, groups and names</span>
                          <span className="radio-help">People also see who in a project role can make the move. Members of a group stay hidden from anyone who isn’t in that group.</span>
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
              <div className="actions">
                <Button appearance="primary" onClick={save} isLoading={saving} isDisabled={!dirty}>Save</Button>
                <Button appearance="subtle" onClick={() => setChoice(saved ? 'names' : 'roles')} isDisabled={!dirty || saving}>Cancel</Button>
              </div>
            </>
          )}
          {error && <p className="inline-msg is-error msg-in" role="alert"><Icon name="error" /><span>{error}</span></p>}
        </section>
        <PracticeCard api={api} host={host} variant="admin" onFlag={add} />
        <section className="card">
          <h2>What Unlatch reads</h2>
          <ul className="plain">
            <li>Workflows, screens, roles and permissions, to check each move. Reading workflows needs the Administer Jira permission for the app.</li>
            <li>The work item’s fields, sub-tasks and history, to check rules that depend on them.</li>
            <li>Nothing leaves Atlassian. Unlatch calls no outside service and no AI model. Rovo does the chat.</li>
          </ul>
        </section>
      </div>
      <Flags flags={flags} dismiss={dismiss} />
    </div>
  );
}
