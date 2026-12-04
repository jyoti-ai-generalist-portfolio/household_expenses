'use client';
//readOnly={!isAdmin} to all three TagListEditor instances, 
// disabled the default <select> dropdowns when !isAdmin, and conditionally 
// rendered the Save/Reset buttons and category/sub-category add/remove controls
//  only when isAdmin is true.

import { useSettings } from '@/components/SettingsProvider';

import { useEffect, useState } from 'react';
import { LogOut, Plus, Save, X } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import { useSession } from '@/components/AppShell';
// added for admin
import { RotateCcw, Shield, Sparkles, Trash2, UserPlus, Users } from 'lucide-react';
import { Alert, Modal } from '@/components/ui';
// added for admin

const LLM_PROVIDERS = [
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'groq', label: 'Groq (OpenAI-compatible)' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic Claude' },
];

const LLM_MODEL_HINTS = {
  gemini: 'gemini-2.5-flash-lite',
  groq: 'openai/gpt-oss-120b',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
};

function TagListEditor({
  title,
  items = [],
  placeholder,
  readOnly = false,
  onAdd,
  onRemove,
}) {
  const [input, setInput] = useState('');

  const submit = () => {
    if (readOnly) return;
    const value = input.trim();

    if (!value || items.includes(value)) return;

    onAdd(value);
    setInput('');
  };

  return (
    <Card>
      <h3
        style={{
          fontSize: '1rem',
          fontWeight: 600,
          marginBottom: '0.75rem',
        }}
      >
        {title}
      </h3>

      {!readOnly && (
        <div
          style={{
            display: 'flex',
            gap: '0.5rem',
            marginBottom: '0.75rem',
          }}
        >
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit();
            }}
            placeholder={placeholder}
            style={{
              flex: 1,
              minWidth: 0,
              padding: '0.375rem 0.625rem',
              borderRadius: '0.5rem',
              border: '1px solid #d1d5db',
              fontSize: '0.875rem',
            }}
          />
          <Button variant="secondary" icon={Plus} onClick={submit}>
            Add
          </Button>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        {items.length === 0 ? (
          <span style={{ fontSize: '0.8125rem', opacity: 0.65 }}>
            None configured
          </span>
        ) : (
          items.map((item) => (
            <span
              key={item}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0.25rem 0.625rem',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                backgroundColor: '#f3f4f6',
                color: '#1f2937',
              }}
            >
              {item}
              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Remove ${item}`}
                  onClick={() => onRemove(item)}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    padding: 0,
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </span>
          ))
        )}
      </div>
    </Card>
  );
}

export default function AccountPage() {
  const { refreshSettings } = useSettings();
  const session = useSession();

  const [settings, setSettings] = useState(null);
  const [selectedCat, setSelectedCat] = useState('');
  const [newCat, setNewCat] = useState('');
  const [newSub, setNewSub] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });

  // added for admin
  const isAdmin = session?.member?.role === 'admin';
  const [resetting, setResetting] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState('member');
  const [addingMember, setAddingMember] = useState(false);
  const [memberBusyId, setMemberBusyId] = useState('');
  const [memberStatus, setMemberStatus] = useState({ type: '', message: '' });

  // BYO LLM settings (admin-only, keys encrypted server-side)
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmStatus, setLlmStatus] = useState({ type: '', message: '' });
  const [llmMeta, setLlmMeta] = useState({
    hasLlm1Key: false,
    llm1KeyPreview: null,
    hasLlm2Key: false,
    llm2KeyPreview: null,
  });
  const [llmForm, setLlmForm] = useState({
    llm1Provider: 'gemini',
    llm1Model: 'gemini-2.5-flash-lite',
    llm1ApiKey: '',
    clearLlm1Key: false,
    llm2Provider: '',
    llm2Model: '',
    llm2ApiKey: '',
    clearLlm2Key: false,
    llmTimeoutMs: 12000,
    aiSendMerchants: false,
  });
  // added for admin

  useEffect(() => {
    let cancelled = false;

    const loadSettings = async () => {
      try {
        const response = await fetch('/api/v1/settings');
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Failed to load settings.');
        }

        if (data.error) {
          throw new Error(data.error);
        }

        if (!cancelled) {
          setSettings(data);
          setSelectedCat(Object.keys(data.categories || {})[0] || '');
        }
      } catch (error) {
        if (!cancelled) {
          setStatus({
            type: 'error',
            message: error.message || 'Failed to load settings.',
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadSettings();

    return () => {
      cancelled = true;
    };
  }, []);

  // added for admin
  useEffect(() => {
    let cancelled = false;

    const loadMembers = async () => {
      try {
        const response = await fetch('/api/v1/household/members', {
          cache: 'no-store',
        });
        const data = await response.json();

        if (!cancelled) {
          if (!response.ok || data.error) {
            setMemberStatus({
              type: 'error',
              message: data.error || 'Failed to load household members.',
            });
          } else {
            setMembers(data.members || []);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setMemberStatus({
            type: 'error',
            message: error.message || 'Failed to load household members.',
          });
        }
      } finally {
        if (!cancelled) {
          setMembersLoading(false);
        }
      }
    };

    loadMembers();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;

    const loadLlmSettings = async () => {
      setLlmLoading(true);
      try {
        const response = await fetch('/api/v1/settings/llm', { cache: 'no-store' });
        const data = await response.json();
        if (!cancelled) {
          if (!response.ok || data.error) {
            setLlmStatus({
              type: 'error',
              message: data.error || 'Failed to load AI / LLM settings.',
            });
          } else if (data.config) {
            const c = data.config;
            setLlmMeta({
              hasLlm1Key: Boolean(c.hasLlm1Key),
              llm1KeyPreview: c.llm1KeyPreview || null,
              hasLlm2Key: Boolean(c.hasLlm2Key),
              llm2KeyPreview: c.llm2KeyPreview || null,
            });
            setLlmForm({
              llm1Provider: c.llm1Provider || 'gemini',
              llm1Model: c.llm1Model || 'gemini-2.5-flash-lite',
              llm1ApiKey: '',
              clearLlm1Key: false,
              llm2Provider: c.llm2Provider || '',
              llm2Model: c.llm2Model || '',
              llm2ApiKey: '',
              clearLlm2Key: false,
              llmTimeoutMs: c.llmTimeoutMs ?? 12000,
              aiSendMerchants: Boolean(c.aiSendMerchants),
            });
          }
        }
      } catch (error) {
        if (!cancelled) {
          setLlmStatus({
            type: 'error',
            message: error.message || 'Failed to load AI / LLM settings.',
          });
        }
      } finally {
        if (!cancelled) setLlmLoading(false);
      }
    };

    loadLlmSettings();

    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const handleSaveLlm = async (event) => {
    event.preventDefault();
    if (!isAdmin || llmSaving) return;

    setLlmSaving(true);
    setLlmStatus({ type: '', message: '' });

    try {
      const payload = {
        llm1Provider: llmForm.llm1Provider,
        llm1Model: llmForm.llm1Model.trim(),
        llm2Provider: llmForm.llm2Provider || null,
        llm2Model: llmForm.llm2Provider ? llmForm.llm2Model.trim() : null,
        llmTimeoutMs: Number(llmForm.llmTimeoutMs) || 12000,
        aiSendMerchants: Boolean(llmForm.aiSendMerchants),
      };

      // Only send API key fields when setting a new key or explicitly clearing an existing key
      if (llmForm.clearLlm1Key) {
        payload.llm1ApiKey = '';
      } else if (llmForm.llm1ApiKey.trim()) {
        payload.llm1ApiKey = llmForm.llm1ApiKey.trim();
      }

      if (llmForm.clearLlm2Key || !llmForm.llm2Provider) {
        payload.llm2ApiKey = '';
      } else if (llmForm.llm2ApiKey.trim()) {
        payload.llm2ApiKey = llmForm.llm2ApiKey.trim();
      }

      const response = await fetch('/api/v1/settings/llm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();

      if (!response.ok || data.error) {
        throw new Error(data.error || 'Failed to save AI / LLM settings.');
      }

      const c = data.config;
      setLlmMeta({
        hasLlm1Key: Boolean(c.hasLlm1Key),
        llm1KeyPreview: c.llm1KeyPreview || null,
        hasLlm2Key: Boolean(c.hasLlm2Key),
        llm2KeyPreview: c.llm2KeyPreview || null,
      });
      setLlmForm((prev) => ({
        ...prev,
        llm1Provider: c.llm1Provider || 'gemini',
        llm1Model: c.llm1Model || '',
        llm1ApiKey: '',
        clearLlm1Key: false,
        llm2Provider: c.llm2Provider || '',
        llm2Model: c.llm2Model || '',
        llm2ApiKey: '',
        clearLlm2Key: false,
        llmTimeoutMs: c.llmTimeoutMs ?? 12000,
        aiSendMerchants: Boolean(c.aiSendMerchants),
      }));
      setLlmStatus({
        type: 'success',
        message: 'AI / LLM settings encrypted and saved for your household.',
      });
    } catch (error) {
      setLlmStatus({
        type: 'error',
        message: error.message || 'Failed to save AI / LLM settings.',
      });
    } finally {
      setLlmSaving(false);
    }
  };
  // added for admin

  const handleSave = async () => {
    if (!isAdmin || !settings || saving) return;

    setSaving(true);
    setStatus({ type: '', message: '' });

    try {
      const response = await fetch('/api/v1/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to save settings.');
      }

      setSettings(result);
      setSelectedCat((current) => {
        const categories = Object.keys(result.categories || {});
        return categories.includes(current) ? current : categories[0] || '';
      });
      await refreshSettings();
      setStatus({
        type: 'success',
        message: 'Household settings saved successfully.',
      });
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.message || 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  // added for admin
  const handleResetDefaults = async () => {
    if (!isAdmin || resetting) return;

    setResetting(true);
    setStatus({ type: '', message: '' });

    try {
      const response = await fetch('/api/v1/settings', { method: 'DELETE' });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to reset settings.');
      }

      setSettings(result);
      setSelectedCat(Object.keys(result.categories || {})[0] || '');
      await refreshSettings();
      setResetModalOpen(false);
      setStatus({
        type: 'success',
        message:
          'Customizations cleared. Restored defaults from household.config.json.',
      });
    } catch (error) {
      setStatus({
        type: 'error',
        message: error.message || 'Failed to reset settings.',
      });
    } finally {
      setResetting(false);
    }
  };

  const handleAddMember = async (event) => {
    event.preventDefault();
    if (!isAdmin || addingMember) return;

    setAddingMember(true);
    setMemberStatus({ type: '', message: '' });

    try {
      const response = await fetch('/api/v1/household/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: memberEmail.trim().toLowerCase(),
          display_name: memberName.trim(),
          role: memberRole,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to add member.');
      }

      setMembers((prev) => [...prev, result.member]);
      setMemberEmail('');
      setMemberName('');
      setMemberRole('member');
      setMemberStatus({
        type: 'success',
        message: `${result.member.email} added to allowlist as ${result.member.role}. They can now sign in with Google.`,
      });
    } catch (error) {
      setMemberStatus({
        type: 'error',
        message: error.message || 'Failed to add member.',
      });
    } finally {
      setAddingMember(false);
    }
  };

  const handleToggleRole = async (target) => {
    if (!isAdmin || memberBusyId) return;
    const nextRole = target.role === 'admin' ? 'member' : 'admin';

    setMemberBusyId(target.id);
    setMemberStatus({ type: '', message: '' });

    try {
      const response = await fetch('/api/v1/household/members', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: target.id, role: nextRole }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to update role.');
      }

      setMembers((prev) =>
        prev.map((m) => (m.id === target.id ? result.member : m)),
      );
      setMemberStatus({
        type: 'success',
        message: `Updated ${target.email} to ${nextRole}.`,
      });
    } catch (error) {
      setMemberStatus({
        type: 'error',
        message: error.message || 'Failed to update role.',
      });
    } finally {
      setMemberBusyId('');
    }
  };

  const handleRemoveMember = async (target) => {
    if (!isAdmin || memberBusyId) return;

    setMemberBusyId(target.id);
    setMemberStatus({ type: '', message: '' });

    try {
      const response = await fetch(
        `/api/v1/household/members?id=${encodeURIComponent(target.id)}`,
        { method: 'DELETE' },
      );
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to remove member.');
      }

      setMembers((prev) => prev.filter((m) => m.id !== target.id));
      setMemberStatus({
        type: 'success',
        message: `Removed ${target.email} from the household allowlist.`,
      });
    } catch (error) {
      setMemberStatus({
        type: 'error',
        message: error.message || 'Failed to remove member.',
      });
    } finally {
      setMemberBusyId('');
    }
  };
  // added for admin

  const updateList = (key, nextList) => {
    if (!isAdmin) return;
    setSettings((current) => ({ ...current, [key]: nextList }));
  };

  const addCategory = () => {
    if (!isAdmin) return;
    const name = newCat.trim();

    if (!name || settings.categories?.[name]) return;

    setSettings((current) => ({
      ...current,
      categories: { ...current.categories, [name]: [] },
    }));
    setSelectedCat(name);
    setNewCat('');
  };

  const removeCategory = (category) => {
    if (!isAdmin) return;
    setSettings((current) => {
      const categories = { ...current.categories };
      delete categories[category];
      return { ...current, categories };
    });

    if (selectedCat === category) {
      const remaining = Object.keys(settings.categories || {}).filter(
        (item) => item !== category,
      );
      setSelectedCat(remaining[0] || '');
    }
  };

  const addSubCategory = () => {
    if (!isAdmin) return;
    const subCategory = newSub.trim();
    const subCategories = settings.categories?.[selectedCat] || [];

    if (!subCategory || !selectedCat || subCategories.includes(subCategory)) {
      return;
    }

    setSettings((current) => ({
      ...current,
      categories: {
        ...current.categories,
        [selectedCat]: [
          ...(current.categories?.[selectedCat] || []),
          subCategory,
        ],
      },
    }));
    setNewSub('');
  };

  const removeSubCategory = (subCategory) => {
    if (!isAdmin) return;
    setSettings((current) => ({
      ...current,
      categories: {
        ...current.categories,
        [selectedCat]: (current.categories?.[selectedCat] || []).filter(
          (item) => item !== subCategory,
        ),
      },
    }));
  };

  const selectStyle = {
    width: '100%',
    padding: '0.5rem',
    borderRadius: '0.5rem',
    border: '1px solid #d1d5db',
    backgroundColor: isAdmin ? '#fff' : '#f9fafb',
  };

  const inputStyle = {
    flex: 1,
    minWidth: 0,
    padding: '0.375rem 0.625rem',
    borderRadius: '0.5rem',
    border: '1px solid #d1d5db',
    fontSize: '0.875rem',
  };

  return (
    <>
      <PageHeader title="Account" />

      <Card>
        <dl className="kv">
          <dt>Name</dt>
          <dd>{session?.member?.display_name ?? '—'}</dd>

          <dt>Google account</dt>
          <dd>{session?.user?.email ?? '—'}</dd>

          <dt>Role</dt>
          <dd>
            <Badge tone="info">{session?.member?.role ?? '—'}</Badge>
          </dd>
        </dl>

        <Button variant="secondary" icon={LogOut} onClick={session?.signOut}>
          Sign out
        </Button>
      </Card>

      {/* added for admin */}
      {!isAdmin && (
        <div style={{ marginTop: '1rem' }}>
          <Alert tone="info">
            You have <strong>member</strong> access. Viewing expenses, budgets,
            and settings is enabled; only a household <strong>admin</strong> can
            modify settings or manage allowlisted members.
          </Alert>
        </div>
      )}

      <div style={{ marginTop: '2rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '0.75rem',
          }}
        >
          <div>
            <h2
              style={{
                fontSize: '1.125rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <Users size={18} aria-hidden="true" />
              Household Members (Google Allowlist)
            </h2>
            <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
              {isAdmin
                ? 'Add Google email addresses to allow sign-in. No invite email is sent—added users can sign in immediately with Google.'
                : 'Allowlisted Google accounts that can access this household ledger.'}
            </p>
          </div>
        </div>

        {memberStatus.message && (
          <div style={{ marginBottom: '0.75rem' }}>
            <Alert
              tone={memberStatus.type === 'success' ? 'success' : 'error'}
              onClose={() => setMemberStatus({ type: '', message: '' })}
            >
              {memberStatus.message}
            </Alert>
          </div>
        )}

        <Card>
          {isAdmin && (
            <form
              onSubmit={handleAddMember}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '0.75rem',
                marginBottom: '1rem',
                paddingBottom: '1rem',
                borderBottom: '1px solid #e5e7eb',
                alignItems: 'end',
              }}
            >
              <div>
                <label
                  htmlFor="new-member-email"
                  style={{
                    display: 'block',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    marginBottom: '0.25rem',
                  }}
                >
                  Google Email *
                </label>
                <input
                  id="new-member-email"
                  type="email"
                  required
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="name@gmail.com"
                  style={{ ...inputStyle, width: '100%' }}
                />
              </div>

              <div>
                <label
                  htmlFor="new-member-name"
                  style={{
                    display: 'block',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    marginBottom: '0.25rem',
                  }}
                >
                  Display Name
                </label>
                <input
                  id="new-member-name"
                  type="text"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="e.g. Ananya"
                  style={{ ...inputStyle, width: '100%' }}
                />
              </div>

              <div>
                <label
                  htmlFor="new-member-role"
                  style={{
                    display: 'block',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    marginBottom: '0.25rem',
                  }}
                >
                  Role
                </label>
                <select
                  id="new-member-role"
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.375rem 0.625rem',
                    borderRadius: '0.5rem',
                    border: '1px solid #d1d5db',
                    fontSize: '0.875rem',
                  }}
                >
                  <option value="member">
                    Member (view &amp; log expenses/budgets)
                  </option>
                  <option value="admin">
                    Admin (full access + settings &amp; members)
                  </option>
                </select>
              </div>

              <div>
                <Button
                  type="submit"
                  icon={UserPlus}
                  loading={addingMember}
                  style={{ width: '100%' }}
                >
                  Add Member
                </Button>
              </div>
            </form>
          )}

          {membersLoading ? (
            <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
              Loading household members...
            </p>
          ) : members.length === 0 ? (
            <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
              No allowlisted members found.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              {members.map((m) => {
                const isSelf = m.email === session?.user?.email?.toLowerCase();
                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.75rem',
                      flexWrap: 'wrap',
                      padding: '0.625rem 0.75rem',
                      borderRadius: '0.5rem',
                      border: '1px solid #e5e7eb',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                        {m.display_name || m.email}{' '}
                        {isSelf && (
                          <span
                            style={{
                              fontWeight: 400,
                              fontSize: '0.75rem',
                              opacity: 0.65,
                            }}
                          >
                            (You)
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.8125rem', opacity: 0.75 }}>
                        {m.email}
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <Badge tone={m.role === 'admin' ? 'success' : 'neutral'}>
                        {m.role}
                      </Badge>

                      {isAdmin && !isSelf && (
                        <>
                          <Button
                            variant="secondary"
                            size="md"
                            icon={Shield}
                            disabled={memberBusyId === m.id}
                            onClick={() => handleToggleRole(m)}
                          >
                            {m.role === 'admin' ? 'Make Member' : 'Make Admin'}
                          </Button>
                          <Button
                            variant="danger"
                            size="md"
                            icon={Trash2}
                            disabled={memberBusyId === m.id}
                            onClick={() => handleRemoveMember(m)}
                          >
                            Remove
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
      {/* added for admin */}

      {isAdmin && (
        <div style={{ marginTop: '2rem' }}>
          <div style={{ marginBottom: '0.75rem' }}>
            <h2
              style={{
                fontSize: '1.125rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <Sparkles size={18} aria-hidden="true" />
              AI / LLM Settings (Bring Your Own API Keys)
            </h2>
            <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
              Configure your household’s own Primary and optional Failover LLM keys. Keys are
              encrypted at rest (AES-256-GCM) and never sent back to browsers. Direct DB queries
              work with 0 LLM tokens even without API keys.
            </p>
          </div>

          {llmStatus.message && (
            <div style={{ marginBottom: '0.75rem' }}>
              <Alert
                tone={llmStatus.type === 'success' ? 'success' : 'error'}
                onClose={() => setLlmStatus({ type: '', message: '' })}
              >
                {llmStatus.message}
              </Alert>
            </div>
          )}

          <Card>
            {llmLoading ? (
              <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
                Loading AI / LLM settings...
              </p>
            ) : (
              <form onSubmit={handleSaveLlm} style={{ display: 'grid', gap: '1.25rem' }}>
                {/* Primary LLM (#1) */}
                <div
                  style={{
                    paddingBottom: '1rem',
                    borderBottom: '1px solid #e5e7eb',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.75rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 600 }}>
                      Primary LLM (#1)
                    </h3>
                    <Badge tone={llmMeta.hasLlm1Key ? 'success' : 'neutral'}>
                      {llmMeta.hasLlm1Key
                        ? `Saved (${llmMeta.llm1KeyPreview})`
                        : 'Not configured'}
                    </Badge>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <label
                        htmlFor="llm1-provider"
                        style={{
                          display: 'block',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          marginBottom: '0.25rem',
                        }}
                      >
                        Provider
                      </label>
                      <select
                        id="llm1-provider"
                        value={llmForm.llm1Provider}
                        onChange={(e) => {
                          const next = e.target.value;
                          setLlmForm((prev) => ({
                            ...prev,
                            llm1Provider: next,
                            llm1Model: LLM_MODEL_HINTS[next] || prev.llm1Model,
                          }));
                        }}
                        style={selectStyle}
                      >
                        {LLM_PROVIDERS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="llm1-model"
                        style={{
                          display: 'block',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          marginBottom: '0.25rem',
                        }}
                      >
                        Model Name
                      </label>
                      <input
                        id="llm1-model"
                        type="text"
                        required
                        value={llmForm.llm1Model}
                        onChange={(e) =>
                          setLlmForm((prev) => ({ ...prev, llm1Model: e.target.value }))
                        }
                        placeholder={LLM_MODEL_HINTS[llmForm.llm1Provider] || 'gemini-2.5-flash-lite'}
                        style={{ ...inputStyle, width: '100%', fontSize: '16px' }}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="llm1-key"
                        style={{
                          display: 'block',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          marginBottom: '0.25rem',
                        }}
                      >
                        API Key {llmMeta.hasLlm1Key ? '(leave blank to keep saved)' : ''}
                      </label>
                      <input
                        id="llm1-key"
                        type="password"
                        autoComplete="new-password"
                        disabled={llmForm.clearLlm1Key}
                        value={llmForm.llm1ApiKey}
                        onChange={(e) =>
                          setLlmForm((prev) => ({ ...prev, llm1ApiKey: e.target.value }))
                        }
                        placeholder={
                          llmMeta.hasLlm1Key
                            ? `Saved ${llmMeta.llm1KeyPreview} — enter new key to replace`
                            : 'Paste your API key'
                        }
                        style={{ ...inputStyle, width: '100%', fontSize: '16px' }}
                      />
                      {llmMeta.hasLlm1Key && (
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.375rem',
                            fontSize: '0.75rem',
                            marginTop: '0.375rem',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={llmForm.clearLlm1Key}
                            onChange={(e) =>
                              setLlmForm((prev) => ({
                                ...prev,
                                clearLlm1Key: e.target.checked,
                                llm1ApiKey: e.target.checked ? '' : prev.llm1ApiKey,
                              }))
                            }
                          />
                          Remove saved Primary key on save
                        </label>
                      )}
                    </div>
                  </div>
                </div>

                {/* Failover LLM (#2 — Optional) */}
                <div
                  style={{
                    paddingBottom: '1rem',
                    borderBottom: '1px solid #e5e7eb',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.75rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 600 }}>
                      Failover LLM (#2 — Optional)
                    </h3>
                    <Badge tone={llmMeta.hasLlm2Key ? 'success' : 'neutral'}>
                      {llmMeta.hasLlm2Key
                        ? `Saved (${llmMeta.llm2KeyPreview})`
                        : 'Disabled'}
                    </Badge>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <label
                        htmlFor="llm2-provider"
                        style={{
                          display: 'block',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          marginBottom: '0.25rem',
                        }}
                      >
                        Provider
                      </label>
                      <select
                        id="llm2-provider"
                        value={llmForm.llm2Provider}
                        onChange={(e) => {
                          const next = e.target.value;
                          setLlmForm((prev) => ({
                            ...prev,
                            llm2Provider: next,
                            llm2Model: next ? LLM_MODEL_HINTS[next] || prev.llm2Model : '',
                          }));
                        }}
                        style={selectStyle}
                      >
                        <option value="">None (disabled)</option>
                        {LLM_PROVIDERS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="llm2-model"
                        style={{
                          display: 'block',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          marginBottom: '0.25rem',
                        }}
                      >
                        Model Name
                      </label>
                      <input
                        id="llm2-model"
                        type="text"
                        disabled={!llmForm.llm2Provider}
                        value={llmForm.llm2Model}
                        onChange={(e) =>
                          setLlmForm((prev) => ({ ...prev, llm2Model: e.target.value }))
                        }
                        placeholder={
                          llmForm.llm2Provider
                            ? LLM_MODEL_HINTS[llmForm.llm2Provider] || 'Model name'
                            : 'Select a provider first'
                        }
                        style={{ ...inputStyle, width: '100%', fontSize: '16px' }}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="llm2-key"
                        style={{
                          display: 'block',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          marginBottom: '0.25rem',
                        }}
                      >
                        API Key {llmMeta.hasLlm2Key ? '(leave blank to keep saved)' : ''}
                      </label>
                      <input
                        id="llm2-key"
                        type="password"
                        autoComplete="new-password"
                        disabled={!llmForm.llm2Provider || llmForm.clearLlm2Key}
                        value={llmForm.llm2ApiKey}
                        onChange={(e) =>
                          setLlmForm((prev) => ({ ...prev, llm2ApiKey: e.target.value }))
                        }
                        placeholder={
                          !llmForm.llm2Provider
                            ? 'Select a provider first'
                            : llmMeta.hasLlm2Key
                              ? `Saved ${llmMeta.llm2KeyPreview} — enter new key to replace`
                              : 'Paste failover API key'
                        }
                        style={{ ...inputStyle, width: '100%', fontSize: '16px' }}
                      />
                      {llmMeta.hasLlm2Key && llmForm.llm2Provider && (
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.375rem',
                            fontSize: '0.75rem',
                            marginTop: '0.375rem',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={llmForm.clearLlm2Key}
                            onChange={(e) =>
                              setLlmForm((prev) => ({
                                ...prev,
                                clearLlm2Key: e.target.checked,
                                llm2ApiKey: e.target.checked ? '' : prev.llm2ApiKey,
                              }))
                            }
                          />
                          Remove saved Failover key on save
                        </label>
                      )}
                    </div>
                  </div>
                </div>

                {/* Timeout & Privacy */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '0.75rem',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <label
                      htmlFor="llm-timeout"
                      style={{
                        display: 'block',
                        fontSize: '0.75rem',
                        fontWeight: 500,
                        marginBottom: '0.25rem',
                      }}
                    >
                      Request Timeout (ms, 3000–60000)
                    </label>
                    <input
                      id="llm-timeout"
                      type="number"
                      min={3000}
                      max={60000}
                      step={1000}
                      value={llmForm.llmTimeoutMs}
                      onChange={(e) =>
                        setLlmForm((prev) => ({ ...prev, llmTimeoutMs: e.target.value }))
                      }
                      style={{ ...inputStyle, width: '100%', fontSize: '16px' }}
                    />
                  </div>

                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      fontSize: '0.875rem',
                      cursor: 'pointer',
                      paddingTop: '1rem',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={llmForm.aiSendMerchants}
                      onChange={(e) =>
                        setLlmForm((prev) => ({
                          ...prev,
                          aiSendMerchants: e.target.checked,
                        }))
                      }
                    />
                    Include merchant &amp; service names in LLM prompts (unchecked = more private)
                  </label>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button type="submit" icon={Save} loading={llmSaving}>
                    {llmSaving ? 'Saving...' : 'Save AI / LLM Settings'}
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      )}

      <div
        style={{
          marginTop: '2rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600 }}>
            Household Settings
          </h2>
          <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
            Configure defaults, dropdown options, and categories.
          </p>
        </div>

        {/* added for admin */}
        {isAdmin && settings && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              icon={RotateCcw}
              onClick={() => setResetModalOpen(true)}
              disabled={saving || resetting}
            >
              Reset to app default settings
            </Button>
            <Button icon={Save} onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save Settings'}
            </Button>
          </div>
        )}
        {/* added for admin */}
      </div>

      {status.message && (
        <div
          role="alert"
          style={{
            marginTop: '1rem',
            padding: '0.75rem 1rem',
            borderRadius: '0.5rem',
            fontSize: '0.875rem',
            border: '1px solid',
            borderColor: status.type === 'success' ? '#bbf7d0' : '#fecaca',
            backgroundColor: status.type === 'success' ? '#f0fdf4' : '#fef2f2',
            color: status.type === 'success' ? '#166534' : '#991b1b',
          }}
        >
          {status.message}
        </div>
      )}

      {loading ? (
        <Card style={{ marginTop: '1rem' }}>
          <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
            Loading household settings...
          </p>
        </Card>
      ) : settings ? (
        <div
          style={{
            marginTop: '1rem',
            display: 'grid',
            gap: '1rem',
          }}
        >
          <Card>
            <h3
              style={{
                fontSize: '1rem',
                fontWeight: 600,
                marginBottom: '0.75rem',
              }}
            >
              Default Form Selections
            </h3>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '1rem',
              }}
            >
              {[
                {
                  key: 'payment_mode',
                  label: 'Default Payment Mode',
                  list: settings.payment_modes || [],
                },
                {
                  key: 'paid_for',
                  label: 'Default Paid For',
                  list: settings.family_members || [],
                },
                {
                  key: 'property_location',
                  label: 'Default Property / Location',
                  list: settings.properties || [],
                },
              ].map(({ key, label, list }) => (
                <div key={key}>
                  <label
                    htmlFor={`default-${key}`}
                    style={{
                      display: 'block',
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      marginBottom: '0.25rem',
                    }}
                  >
                    {label}
                  </label>
                  <select
                    id={`default-${key}`}
                    disabled={!isAdmin}
                    value={settings.defaults?.[key] || ''}
                    onChange={(event) =>
                      setSettings((current) => ({
                        ...current,
                        defaults: {
                          ...current.defaults,
                          [key]: event.target.value,
                        },
                      }))
                    }
                    style={selectStyle}
                  >
                    <option value="">Select an option</option>
                    {list.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </Card>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '1rem',
            }}
          >
            <TagListEditor
              title="Properties & Locations"
              items={settings.properties || []}
              placeholder="e.g. Bangalore/HSR"
              readOnly={!isAdmin}
              onAdd={(value) =>
                updateList('properties', [...(settings.properties || []), value])
              }
              onRemove={(value) =>
                updateList(
                  'properties',
                  (settings.properties || []).filter((item) => item !== value),
                )
              }
            />

            <TagListEditor
              title="Payment Modes"
              items={settings.payment_modes || []}
              placeholder="e.g. HDFC Regalia CC"
              readOnly={!isAdmin}
              onAdd={(value) =>
                updateList('payment_modes', [
                  ...(settings.payment_modes || []),
                  value,
                ])
              }
              onRemove={(value) =>
                updateList(
                  'payment_modes',
                  (settings.payment_modes || []).filter((item) => item !== value),
                )
              }
            />

            <TagListEditor
              title="Family Members (Paid For)"
              items={settings.family_members || []}
              placeholder="e.g. Parents"
              readOnly={!isAdmin}
              onAdd={(value) =>
                updateList('family_members', [
                  ...(settings.family_members || []),
                  value,
                ])
              }
              onRemove={(value) =>
                updateList(
                  'family_members',
                  (settings.family_members || []).filter((item) => item !== value),
                )
              }
            />
          </div>

          <Card>
            <h3
              style={{
                fontSize: '1rem',
                fontWeight: 600,
                marginBottom: '0.75rem',
              }}
            >
              Expense Categories & Sub-Categories
            </h3>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '1.5rem',
              }}
            >
              <div>
                <label
                  htmlFor="new-category"
                  style={{
                    display: 'block',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    marginBottom: '0.375rem',
                  }}
                >
                  Main Categories
                </label>

                {isAdmin && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.5rem',
                      marginBottom: '0.75rem',
                    }}
                  >
                    <input
                      id="new-category"
                      type="text"
                      value={newCat}
                      onChange={(event) => setNewCat(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') addCategory();
                      }}
                      placeholder="New main category..."
                      style={inputStyle}
                    />
                    <Button
                      variant="secondary"
                      icon={Plus}
                      onClick={addCategory}
                    >
                      Add
                    </Button>
                  </div>
                )}

                <div
                  style={{
                    border: '1px solid #e5e7eb',
                    borderRadius: '0.5rem',
                    maxHeight: '16rem',
                    overflowY: 'auto',
                  }}
                >
                  {Object.keys(settings.categories || {}).length === 0 ? (
                    <p
                      style={{
                        padding: '0.75rem',
                        fontSize: '0.875rem',
                        opacity: 0.7,
                      }}
                    >
                      No categories yet. Add a main category above.
                    </p>
                  ) : (
                    Object.keys(settings.categories || {}).map((category) => (
                      <div
                        key={category}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.5rem 0.75rem',
                          fontSize: '0.875rem',
                          borderBottom: '1px solid #f3f4f6',
                          backgroundColor:
                            selectedCat === category ? '#eff6ff' : 'transparent',
                          color:
                            selectedCat === category ? '#1d4ed8' : 'inherit',
                          fontWeight: selectedCat === category ? 600 : 400,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedCat(category)}
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: 'inherit',
                            font: 'inherit',
                            cursor: 'pointer',
                          }}
                        >
                          {category}
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            aria-label={`Remove category ${category}`}
                            onClick={() => removeCategory(category)}
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              padding: '0.25rem',
                            }}
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h4
                  style={{
                    fontSize: '0.875rem',
                    fontWeight: 600,
                    marginBottom: '0.375rem',
                  }}
                >
                  Sub-Categories for: {selectedCat || 'None'}
                </h4>

                {isAdmin && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.5rem',
                      marginBottom: '0.75rem',
                    }}
                  >
                    <input
                      type="text"
                      value={newSub}
                      onChange={(event) => setNewSub(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') addSubCategory();
                      }}
                      disabled={!selectedCat}
                      placeholder="New sub-category..."
                      style={inputStyle}
                    />
                    <Button
                      variant="secondary"
                      icon={Plus}
                      onClick={addSubCategory}
                      disabled={!selectedCat}
                    >
                      Add
                    </Button>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignContent: 'flex-start',
                    gap: '0.5rem',
                    padding: '0.75rem',
                    border: '1px solid #e5e7eb',
                    borderRadius: '0.5rem',
                    minHeight: '7.5rem',
                  }}
                >
                  {(settings.categories?.[selectedCat] || []).length === 0 ? (
                    <p style={{ fontSize: '0.875rem', opacity: 0.7 }}>
                      {selectedCat
                        ? 'No sub-categories added yet.'
                        : 'Select a main category to manage its sub-categories.'}
                    </p>
                  ) : (
                    (settings.categories?.[selectedCat] || []).map(
                      (subCategory) => (
                        <span
                          key={subCategory}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.375rem',
                            padding: '0.25rem 0.625rem',
                            borderRadius: '9999px',
                            fontSize: '0.75rem',
                            backgroundColor: '#f3f4f6',
                            color: '#1f2937',
                          }}
                        >
                          {subCategory}
                          {isAdmin && (
                            <button
                              type="button"
                              aria-label={`Remove sub-category ${subCategory}`}
                              onClick={() => removeSubCategory(subCategory)}
                              style={{
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                padding: 0,
                              }}
                            >
                              <X size={14} />
                            </button>
                          )}
                        </span>
                      ),
                    )
                  )}
                </div>
              </div>
            </div>
          </Card>
        </div>
      ) : (
        <Card style={{ marginTop: '1rem' }}>
          <p style={{ fontSize: '0.875rem' }}>
            Household settings could not be loaded. Please refresh the page or
            try again later.
          </p>
        </Card>
      )}

      {/* added for admin */}
      {resetModalOpen && (
        <Modal
          title="Reset to app default settings?"
          onClose={() => !resetting && setResetModalOpen(false)}
          footer={
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.5rem',
              }}
            >
              <Button
                variant="secondary"
                onClick={() => setResetModalOpen(false)}
                disabled={resetting}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={resetting}
                onClick={handleResetDefaults}
              >
                Clear &amp; Restore Defaults
              </Button>
            </div>
          }
        >
          <p style={{ fontSize: '0.875rem', lineHeight: 1.5 }}>
            This will delete your household’s saved customizations in Supabase
            and restore the default categories, sub-categories, properties,
            payment modes, and family members from{' '}
            <code>config/household.config.json</code>. Existing recorded
            expenses and budgets will not be altered.
          </p>
        </Modal>
      )}
      {/* added for admin */}
    </>
  );
}