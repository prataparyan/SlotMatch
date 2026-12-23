import { createRoot } from 'react-dom/client';
import { App } from './main.tsx';
import { Workspace } from './Workspace.tsx';

createRoot(document.getElementById('root')!).render(
  <Workspace>{(data, workspace) => <App data={data} workspace={workspace} />}</Workspace>,
);
