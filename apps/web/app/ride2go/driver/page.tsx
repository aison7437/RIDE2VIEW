import WorkspaceGate from '../../components/WorkspaceGate';
import WorkspaceDashboard from '../../components/WorkspaceDashboard';
export default function Ride2GoDriverHome(){return <WorkspaceGate role="driver"><WorkspaceDashboard role="driver" title="Ride2Go driver workspace" subtitle="Review driver readiness, availability and assigned mobility work." endpoints={['/api/mobility/dashboard','/api/driver/profile','/api/driver/availability','/api/ride2go/trips']} /></WorkspaceGate>;}
