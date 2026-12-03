import React, { useState } from 'react';
import { Crown, LogOut, Mail, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  guardianApi,
  type GuardianFamilyBundle,
  type GuardianInvitationDto,
} from '../../lib/guardianApi.ts';

interface GuardianFamilyViewProps {
  isSignedIn: boolean;
  currentUid: string;
  families: GuardianFamilyBundle[];
  incomingInvitations: GuardianInvitationDto[];
  onRefresh: () => Promise<void>;
}

export const GuardianFamilyView: React.FC<GuardianFamilyViewProps> = ({
  isSignedIn,
  currentUid,
  families,
  incomingInvitations,
  onRefresh,
}) => {
  const [familyName, setFamilyName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'guardian' | 'child'>('child');
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>(families[0]?.family.id || '');
  const [inviteTokenOutput, setInviteTokenOutput] = useState<string | null>(null);
  const [manualInviteToken, setManualInviteToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBundle =
    families.find((f) => f.family.id === selectedFamilyId) || families[0] || null;
  const canManage =
    activeBundle?.myRole === 'owner' || activeBundle?.myRole === 'guardian';

  const handleCreateFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!familyName.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await guardianApi.createFamily(familyName.trim());
      setFamilyName('');
      setSelectedFamilyId(res.family.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create family.');
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBundle || !inviteEmail.trim() || busy) return;
    setBusy(true);
    setError(null);
    setInviteTokenOutput(null);
    try {
      const res = await guardianApi.inviteMember(
        activeBundle.family.id,
        inviteEmail.trim(),
        inviteRole
      );
      setInviteEmail('');
      setInviteTokenOutput(res.inviteToken);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleRespond = async (
    params: { invitationId?: string; inviteToken?: string },
    action: 'accept' | 'reject'
  ) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await guardianApi.respondToInvitation({ ...params, action });
      setManualInviteToken('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to respond to invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (targetUid: string) => {
    if (!activeBundle || busy) return;
    setBusy(true);
    setError(null);
    try {
      await guardianApi.removeMember(activeBundle.family.id, targetUid);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferOwnership = async (newOwnerUid: string) => {
    if (!activeBundle || busy) return;
    setBusy(true);
    setError(null);
    try {
      await guardianApi.transferOwnership(activeBundle.family.id, newOwnerUid);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to transfer ownership.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!activeBundle || busy) return;
    setBusy(true);
    setError(null);
    try {
      await guardianApi.leaveFamily(activeBundle.family.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to leave family.');
    } finally {
      setBusy(false);
    }
  };

  if (!isSignedIn) {
    return (
      <ThemeCard className="p-6">
        <h3 className="text-base font-bold" style={{ color: 'var(--ff-text-primary)' }}>
          Sign In Required for Family Circle
        </h3>
        <p className="text-xs mt-1" style={{ color: 'var(--ff-text-secondary)' }}>
          Family Circle requires a verified Google / Firebase account. Guest sessions cannot create families or pair devices.
        </p>
      </ThemeCard>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="px-4 py-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Incoming Invitations */}
      {incomingInvitations.length > 0 && (
        <ThemeCard className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            <Mail className="w-4 h-4" style={{ color: 'var(--ff-accent-text)' }} />
            <span>Pending Family Invitations ({incomingInvitations.length})</span>
          </div>
          <div className="space-y-2">
            {incomingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3"
                style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-border-color)' }}
              >
                <div className="text-xs">
                  <div className="font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                    {inv.familyName} · Role: <span className="uppercase">{inv.targetRole}</span>
                  </div>
                  <div style={{ color: 'var(--ff-text-muted)' }}>
                    Invited by {inv.inviterName} · Expires {new Date(inv.expiresAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <ThemeButton
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={() => void handleRespond({ invitationId: inv.id }, 'accept')}
                  >
                    Accept
                  </ThemeButton>
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleRespond({ invitationId: inv.id }, 'reject')}
                  >
                    Decline
                  </ThemeButton>
                </div>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {/* Create Family or Join by Token */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            <Users className="w-4 h-4" style={{ color: 'var(--ff-accent-text)' }} />
            <span>Create a Family Group</span>
          </div>
          <form onSubmit={handleCreateFamily} className="flex gap-2">
            <input
              type="text"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              placeholder="e.g. Munshi Family"
              maxLength={64}
              required
              className="flex-1 px-3 py-2 rounded-xl border text-xs bg-transparent"
              style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
            />
            <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
              Create
            </ThemeButton>
          </form>
        </ThemeCard>

        <ThemeCard className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold" style={{ color: 'var(--ff-text-primary)' }}>
            <UserPlus className="w-4 h-4" style={{ color: 'var(--ff-accent-text)' }} />
            <span>Accept Invite by Token</span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualInviteToken}
              onChange={(e) => setManualInviteToken(e.target.value)}
              placeholder="Paste single-use invite token"
              className="flex-1 px-3 py-2 rounded-xl border text-xs font-mono bg-transparent"
              style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
            />
            <ThemeButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy || !manualInviteToken.trim()}
              onClick={() => void handleRespond({ inviteToken: manualInviteToken.trim() }, 'accept')}
            >
              Join
            </ThemeButton>
          </div>
        </ThemeCard>
      </div>

      {/* Active Family Details */}
      {activeBundle ? (
        <ThemeCard className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              {families.length > 1 && (
                <select
                  value={activeBundle.family.id}
                  onChange={(e) => setSelectedFamilyId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border text-xs font-semibold bg-transparent"
                  style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
                >
                  {families.map((f) => (
                    <option key={f.family.id} value={f.family.id} className="bg-slate-900">
                      {f.family.name}
                    </option>
                  ))}
                </select>
              )}
              <h3 className="text-base font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                {activeBundle.family.name}
              </h3>
              <ThemeBadge tone="accent">Your Role: {activeBundle.myRole.toUpperCase()}</ThemeBadge>
            </div>

            <ThemeButton variant="secondary" size="sm" disabled={busy} onClick={() => void handleLeave()}>
              <LogOut className="w-3.5 h-3.5 mr-1" /> Leave Family
            </ThemeButton>
          </div>

          {/* Member List */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ff-text-muted)' }}>
              Members ({activeBundle.members.length})
            </div>
            {activeBundle.members.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2"
                style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-border-color)' }}
              >
                <div className="text-xs">
                  <div className="font-bold flex items-center gap-2" style={{ color: 'var(--ff-text-primary)' }}>
                    <span>{m.displayName}</span>
                    <ThemeBadge tone={m.role === 'owner' ? 'warning' : m.role === 'guardian' ? 'accent' : 'neutral'}>
                      {m.role === 'owner' ? 'Owner / Guardian' : m.role === 'guardian' ? 'Parent / Guardian' : 'Child / Member'}
                    </ThemeBadge>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--ff-text-muted)' }}>
                    {m.email || m.userId}
                  </div>
                </div>

                {m.userId !== currentUid && canManage && m.role !== 'owner' && (
                  <div className="flex items-center gap-2">
                    {activeBundle.myRole === 'owner' && m.role === 'guardian' && (
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleTransferOwnership(m.userId)}
                      >
                        <Crown className="w-3.5 h-3.5 mr-1" /> Make Owner
                      </ThemeButton>
                    )}
                    {(activeBundle.myRole === 'owner' || m.role === 'child') && (
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleRemove(m.userId)}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" /> Remove
                      </ThemeButton>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Invite Member (Guardians / Owner only) */}
          {canManage && (
            <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--ff-border-color)' }}>
              <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                <Shield className="w-4 h-4" style={{ color: 'var(--ff-accent-text)' }} />
                <span>Invite Member (Single-Use 48h Token)</span>
              </div>
              <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="member@example.com"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border text-xs bg-transparent"
                  style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value === 'guardian' ? 'guardian' : 'child')}
                  className="px-3 py-2 rounded-xl border text-xs bg-transparent"
                  style={{ borderColor: 'var(--ff-border-color)', color: 'var(--ff-text-primary)' }}
                >
                  <option value="child" className="bg-slate-900">Child / Member</option>
                  <option value="guardian" className="bg-slate-900">Parent / Guardian</option>
                </select>
                <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
                  Send Invite
                </ThemeButton>
              </form>

              {inviteTokenOutput && (
                <div className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs space-y-1">
                  <div className="font-bold text-emerald-300">Single-use Invite Token Created (share securely):</div>
                  <code className="block font-mono text-[11px] break-all select-all text-emerald-100">
                    {inviteTokenOutput}
                  </code>
                </div>
              )}

              {activeBundle.pendingInvitations.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--ff-text-muted)' }}>
                    Pending Sent Invitations ({activeBundle.pendingInvitations.length})
                  </div>
                  {activeBundle.pendingInvitations.map((pi) => (
                    <div
                      key={pi.id}
                      className="px-3 py-2 rounded-xl border text-xs flex items-center justify-between"
                      style={{ background: 'var(--ff-surface-subtle)', borderColor: 'var(--ff-border-color)' }}
                    >
                      <span>{pi.inviteeEmail} ({pi.targetRole})</span>
                      <ThemeBadge tone="warning">Pending</ThemeBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </ThemeCard>
      ) : (
        <ThemeCard className="p-6 text-xs" style={{ color: 'var(--ff-text-secondary)' }}>
          You are not in a Family Circle yet. Create a family group above or accept an invitation.
        </ThemeCard>
      )}
    </div>
  );
};

