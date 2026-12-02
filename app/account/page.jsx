'use client';
import { useSettings } from '@/components/SettingsProvider';

import { useEffect, useState } from 'react';
import { LogOut, Plus, Save, X } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import PageHeader from '@/components/PageHeader';
import { useSession } from '@/components/AppShell';

function TagListEditor({ title, items = [], placeholder, onAdd, onRemove }) {
  const [input, setInput] = useState('');

  const submit = () => {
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

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        {items.map((item) => (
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
          </span>
        ))}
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

  const handleSave = async () => {
    if (!settings || saving) return;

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

  const updateList = (key, nextList) => {
    setSettings((current) => ({ ...current, [key]: nextList }));
  };

  const addCategory = () => {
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
    const subCategory = newSub.trim();
    const subCategories = settings.categories?.[selectedCat] || [];

    if (!subCategory || !selectedCat || subCategories.includes(subCategory)) {
      return;
    }

    setSettings((current) => ({
      ...current,
      categories: {
        ...current.categories,
        [selectedCat]: [...(current.categories?.[selectedCat] || []), subCategory],
      },
    }));
    setNewSub('');
  };

  const removeSubCategory = (subCategory) => {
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

        <Button
          variant="secondary"
          icon={LogOut}
          onClick={session?.signOut}
        >
          Sign out
        </Button>
      </Card>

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

        {settings && (
          <Button icon={Save} onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        )}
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
                    (settings.categories?.[selectedCat] || []).map((subCategory) => (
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
                      </span>
                    ))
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
    </>
  );
}
