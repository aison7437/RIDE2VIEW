import WorkspaceGate from '../components/WorkspaceGate';
import { RoleWorkspace } from '../[role]/page';
import AdminRoleReview from '../components/AdminRoleReview';
export default function AdminHome(){return <WorkspaceGate role="admin"><RoleWorkspace role="admin" /><AdminRoleReview /></WorkspaceGate>;}
