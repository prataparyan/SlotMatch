import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../main.tsx';
import { ThemeToggle } from '../ThemeToggle.tsx';
import type { WorkspaceActions } from '../workspaceTypes.ts';
import type { Drive } from '../../shared.ts';
import { errorMessage } from '../../shared.ts';
import { recommendCapacity } from '../../backend/capacity.ts';
import { runLab } from '../../backend/lab.ts';
import { college, propose, report, sampleDrive, updateStatus } from './model.ts';
import './demo.css';

async function unavailable(): Promise<never> {
  throw Error('This action requires the full application.');
}

// Explicit allowlist. No request falls through to the server, even if a new
// dashboard feature is added without implementing its demo action.
function Demo({ initial }: { initial: Drive }) {
  const [drive, setDrive] = useState(initial);
  const workspace: WorkspaceActions = {
    demoCollege: college,
    isolated: true,
    username: 'demo',
    changed: false,
    old: null,
    online: false,
    refreshRevision: drive.version,
    async campus<T>(path: string, method = 'GET', body?: unknown) {
      if (method === 'POST' && path === 'lab') return (await runLab(body)) as T;
      if (method === 'GET' && path === 'drives/' + drive.id + '/capacity')
        return (await recommendCapacity(drive)) as T;
      if (method === 'GET' && path === 'campuses/' + college.id + '/analytics')
        return report(drive) as T;
      return unavailable();
    },
    preview: async (input) => (await propose(input, drive)).preview,
    save: async (input) => setDrive((await propose(input, drive)).drive),
    interview: async (id, action, minutes) => setDrive(updateStatus(drive, id, action, minutes)),
    create: unavailable,
    refresh: unavailable,
    studentLogin: unavailable,
    list: unavailable,
    deleteDrive: unavailable,
    open: unavailable,
    share: unavailable,
    logout: unavailable,
    changePassword: unavailable,
  };
  return <App data={drive} workspace={workspace} />;
}

const root = createRoot(document.getElementById('root')!);
sampleDrive()
  .then((initial) => root.render(<Demo initial={initial} />))
  .catch((error) => {
    root.render(
      <main className="wrap entryError">
        <ThemeToggle />
        <h1>Couldn’t open the demo</h1>
        <p role="alert">{errorMessage(error)}</p>
        <p>
          Use a browser with WebAssembly enabled, or{' '}
          <a href="https://github.com/prataparyan/SlotMatch">run SlotMatch locally</a>.
        </p>
        <button onClick={() => window.location.reload()}>Try again</button>
      </main>,
    );
  });
