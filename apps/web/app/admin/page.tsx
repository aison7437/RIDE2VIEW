import WorkspaceGate from '../components/WorkspaceGate';
import { RoleWorkspace } from '../[role]/page';
import AdminRoleReview from '../components/AdminRoleReview';
import AdminEvidenceReview from '../components/AdminEvidenceReview';
export default function AdminHome(){return <WorkspaceGate role="admin"><RoleWorkspace role="admin" /><AdminEvidenceReview /><AdminRoleReview /></WorkspaceGate>;}
