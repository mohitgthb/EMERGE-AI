import { ArrowUpRight, ClipboardList } from 'lucide-react';

const accounts = [
  { label: 'Ambulance', role: 'AMBULANCE', id: 'AMB-001', login: 'MH-12-AMB-001' },
  { label: 'Fire brigade', role: 'FIRE_BRIGADE', id: 'FB-001', login: 'MH-12-FB-001' },
  { label: 'Police', role: 'POLICE', id: 'PU-001', login: 'MH-12-POL-001' },
  { label: 'Hospital', role: 'HOSPITAL', id: 'HOSP-001', login: 'Ruby Hall Clinic' },
];

export default function ReviewerSidebar({ password }: { password: string }) {
  return (
    <aside aria-label="Reviewer logins" className="mx-4 mb-6 rounded-xl border bg-card p-5 text-sm shadow-sm lg:mx-0 lg:mt-10">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <ClipboardList className="h-5 w-5 text-primary" /> Reviewer logins
      </h2>
      <p className="mt-2 text-xs text-muted-foreground">Select a role, then enter the registration number or hospital name shown below.</p>
      <div className="my-4 rounded-lg bg-primary/10 p-3">
        <p className="text-xs font-medium">Sample password for all five accounts</p>
        <code className="select-all text-base font-semibold text-primary">{password}</code>
      </div>
      <ul className="divide-y">
        {accounts.map(({ label, role, id, login }) => (
          <li className="py-3" key={role}>
            <a className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" href={'/login?role=' + role}>
              {label}<ArrowUpRight size={15} />
            </a>
            <span className="float-right font-mono text-xs text-muted-foreground">{id}</span>
            <code className="mt-1 block select-all">{login}</code>
          </li>
        ))}
      </ul>
      <div className="border-t pt-3">
        <h3 className="font-semibold">Administrator</h3>
        <p className="my-1">User ID <code className="select-all">ADMIN-001</code></p>
        <p className="text-xs text-muted-foreground">Admin login URL</p>
        <a href="/admin/login" className="break-all text-primary underline">{window.location.origin}/admin/login</a>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Academic demo accounts for reviewers. If the database was reseeded, use the current demo password.</p>
    </aside>
  );
}
