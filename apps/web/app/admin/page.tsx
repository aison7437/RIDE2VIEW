import WorkspaceGate from '../components/WorkspaceGate';
import WorkspaceDashboard from '../components/WorkspaceDashboard';
import AdminRoleReview from '../components/AdminRoleReview';
export default function AdminHome(){return <WorkspaceGate role="admin"><WorkspaceDashboard role="admin" title="Administration" subtitle="Review role grants and oversee platform operations." endpoints={['/api/admin/users','/api/admin/audit','/api/admin/payment-operations']} /><AdminRoleReview /></WorkspaceGate>;}
