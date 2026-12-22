import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api.ts';
import { ROLE_LABELS, useUser } from '../session.tsx';
import { Avatar, Badge, Button, Card, ErrorText, Field, Input, PageHeader } from '../ui.tsx';

export function Account() {
  const user = useUser();
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [done, setDone] = useState(false);
  const change = useMutation({
    mutationFn: () => api.post('/api/auth/password', { current, next }),
    onSuccess: () => {
      setDone(true);
      setCurrent('');
      setNext('');
      setConfirmPw('');
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
  const mismatch = confirmPw.length > 0 && next !== confirmPw;
  return (
    <div className="max-w-2xl">
      <PageHeader title="Your account" />
      <div className="space-y-4">
        <Card title="Profile">
          <div className="flex items-center gap-4">
            <Avatar name={user.name} className="h-12 w-12 text-base" />
            <div>
              <div className="text-base font-semibold text-slate-900">{user.name}</div>
              <div className="text-sm text-slate-500">{user.email}</div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {user.roles.map((r) => (
                  <Badge key={r} color="indigo">
                    {ROLE_LABELS[r] ?? r}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Your name appears on every signature you make. Your password is your electronic signature: you re-enter it to sign QA checkpoints, approve versions and redlines, and close
            runs. Never share it — if someone else needs to sign on your device, they use “Someone else is signing” with their own password.
          </p>
        </Card>
        <Card title="Change password">
          {user.mustChangePassword && <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">You are using a temporary password. Please choose your own.</div>}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setDone(false);
              change.mutate();
            }}
          >
            <Field label="Current password">
              <Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
            </Field>
            <Field label="New password" hint="At least 10 characters.">
              <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Confirm new password" error={mismatch ? 'Passwords do not match.' : null}>
              <Input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
            </Field>
            <ErrorText error={change.error} />
            {done && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Password changed.</div>}
            <Button type="submit" variant="primary" busy={change.isPending} disabled={!current || next.length < 10 || next !== confirmPw}>
              Change password
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
