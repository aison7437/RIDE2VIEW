import WorkspaceGate from '../components/WorkspaceGate';
import { RoleWorkspace } from '../[role]/page';
export default function AgentHome(){return <WorkspaceGate role="agent"><RoleWorkspace role="agent" /></WorkspaceGate>;}
