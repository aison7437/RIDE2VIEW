import WorkspaceGate from '../components/WorkspaceGate';
import WorkspaceDashboard from '../components/WorkspaceDashboard';
export default function AgentHome(){return <WorkspaceGate role="agent"><WorkspaceDashboard role="agent" title="Agent workspace" subtitle="Manage verified property supply, viewing requests and qualified leads." endpoints={['/api/agent/dashboard','/api/agent/leads','/api/agent/commissions']} /></WorkspaceGate>;}
