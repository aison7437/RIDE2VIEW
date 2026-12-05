import WorkspaceGate from '../components/WorkspaceGate';
import WorkspaceDashboard from '../components/WorkspaceDashboard';
export default function AdminHome(){return <WorkspaceGate role="admin"><WorkspaceDashboard role="admin" title="Administration" subtitle="Review role grants and oversee platform operations." endpoints={['/api/admin/roles/requests','/api/admin/users','/api/admin/audit','/api/admin/payment-operations']} /></WorkspaceGate>;}
