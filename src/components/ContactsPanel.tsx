import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Ban,
  Camera,
  Check,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { CallType, Contact } from '../types/beamcall';
import { AVATAR_PRESETS } from '../utils/avatars';
import { compressContactAvatarFile } from '../utils/avatarImage';
import { formatBeamId, isValidBeamId, maskBeamId, sanitizeBeamIdDigits } from '../utils/beamId';
import { AvatarBadge } from './AvatarBadge';

interface ContactsPanelProps {
  contacts: Contact[];
  blockedBeamIds: Set<string>;
  streamerMode: boolean;
  showAddForm: boolean;
  onToggleAddForm: (open: boolean) => void;
  onAddContact: (input: {
    name: string;
    beamId: string;
    avatarId: string;
    avatarDataUrl?: string;
  }) => Promise<void>;
  onUpdateContact: (
    contact: Contact,
    patch: { name?: string; avatarId?: string; avatarDataUrl?: string }
  ) => Promise<void>;
  onDeleteContact: (contactId: string) => Promise<void>;
  onBlockBeamId: (beamId: string, label?: string) => Promise<void>;
  onUnblockBeamId: (beamId: string) => Promise<void>;
  onCallContact: (beamId: string, callType: CallType) => void;
}

export const ContactsPanel: React.FC<ContactsPanelProps> = ({
  contacts,
  blockedBeamIds,
  streamerMode,
  showAddForm,
  onToggleAddForm,
  onAddContact,
  onUpdateContact,
  onDeleteContact,
  onBlockBeamId,
  onUnblockBeamId,
  onCallContact,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [newBeamId, setNewBeamId] = useState('');
  const [newAvatarId, setNewAvatarId] = useState(AVATAR_PRESETS[0].id);
  const [newAvatarDataUrl, setNewAvatarDataUrl] = useState<string | undefined>(
    undefined
  );
  const [compressingNew, setCompressingNew] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingAvatarId, setEditingAvatarId] = useState(AVATAR_PRESETS[0].id);
  const [editingAvatarDataUrl, setEditingAvatarDataUrl] = useState<string | undefined>(
    undefined
  );
  const [compressingEdit, setCompressingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const addFileInputRef = useRef<HTMLInputElement | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredContacts = contacts.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    if (c.name.toLowerCase().includes(q)) return true;
    if (!streamerMode && c.beamId.includes(q.replace(/\s+/g, ''))) return true;
    return false;
  });

  const handleNewAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setCompressingNew(true);
    try {
      const dataUrl = await compressContactAvatarFile(file);
      setNewAvatarDataUrl(dataUrl);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to process avatar image.'
      );
    } finally {
      setCompressingNew(false);
    }
  };

  const handleEditAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setEditError(null);
    setCompressingEdit(true);
    try {
      const dataUrl = await compressContactAvatarFile(file);
      setEditingAvatarDataUrl(dataUrl);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to process avatar image.'
      );
    } finally {
      setCompressingEdit(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const digits = sanitizeBeamIdDigits(newBeamId);

    if (!trimmedName) {
      setFormError('Please enter a contact name.');
      return;
    }
    if (!isValidBeamId(digits)) {
      setFormError('Enter a valid 8-digit BeamID.');
      return;
    }
    if (contacts.some((c) => c.beamId === digits)) {
      setFormError('This BeamID is already saved in your contacts.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      await onAddContact({
        name: trimmedName,
        beamId: digits,
        avatarId: newAvatarId,
        avatarDataUrl: newAvatarDataUrl,
      });
      setNewName('');
      setNewBeamId('');
      setNewAvatarId(AVATAR_PRESETS[0].id);
      setNewAvatarDataUrl(undefined);
      onToggleAddForm(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save contact.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (contact: Contact) => {
    setEditError(null);
    setEditingId(contact.id);
    setEditingName(contact.name);
    setEditingAvatarId(contact.avatarId);
    setEditingAvatarDataUrl(contact.avatarDataUrl);
  };

  const handleSaveEdit = async (contact: Contact) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditError('Contact name cannot be empty.');
      return;
    }
    setEditError(null);
    setSavingEdit(true);
    try {
      await onUpdateContact(contact, {
        name: trimmed,
        avatarId: editingAvatarId,
        avatarDataUrl: editingAvatarDataUrl ?? '',
      });
      setEditingId(null);
      setEditingName('');
      setEditingAvatarDataUrl(undefined);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Unable to update contact.'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="p-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-[#80868B] dark:text-[#7D8898] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="contacts-search" className="sr-only">
            Search contacts
          </label>
          <input
            id="contacts-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={streamerMode ? 'Search contacts' : 'Search name or BeamID'}
            className="w-full h-11 pl-10 pr-4 rounded-full bg-[#F4F8FD] dark:bg-[#162033] border border-[#DCE7F5] dark:border-[#263449] text-sm text-[#1A1D21] dark:text-[#F1F5F9] placeholder:text-[#80868B] dark:placeholder:text-[#6B7788] focus:bg-white dark:focus:bg-[#1B283E] focus:border-[#1A73E8] focus:outline-none transition-colors"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            onToggleAddForm(!showAddForm);
          }}
          className="min-h-[44px] px-4 py-2 rounded-full bg-[#1A73E8] text-white hover:bg-[#1765CC] active:scale-95 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer select-none"
        >
          {showAddForm ? (
            <>
              <X className="w-4 h-4" aria-hidden="true" />
              <span>Close</span>
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add</span>
            </>
          )}
        </button>
      </div>

      {showAddForm && (
        <motion.form
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="mt-4 p-4 rounded-3xl bg-[#F4F8FD] dark:bg-[#162033] border border-[#DCE7F5] dark:border-[#263449] space-y-3"
        >
          <div className="flex items-center gap-3">
            <AvatarBadge
              name={newName || 'New Contact'}
              avatarId={newAvatarId}
              avatarDataUrl={newAvatarDataUrl}
              size="lg"
              className="shrink-0"
            />
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <input
                ref={addFileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleNewAvatarFile(e)}
                className="sr-only"
                aria-label="Choose custom contact photo"
              />
              <button
                type="button"
                disabled={compressingNew}
                onClick={() => addFileInputRef.current?.click()}
                className="min-h-[38px] px-3.5 rounded-full bg-white dark:bg-[#1E293B] border border-[#DCE7F5] dark:border-[#2E3E56] hover:bg-[#E8F0FE] dark:hover:bg-[#26364D] text-xs font-medium text-[#1967D2] dark:text-[#8AB4F8] flex items-center gap-1.5 cursor-pointer select-none transition-colors"
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{compressingNew ? 'Processing...' : 'Choose photo'}</span>
              </button>
              {newAvatarDataUrl && (
                <button
                  type="button"
                  onClick={() => setNewAvatarDataUrl(undefined)}
                  className="min-h-[38px] px-3 rounded-full bg-white dark:bg-[#1E293B] border border-[#FAD2CF] dark:border-[#6A2B2A] text-xs font-medium text-[#C5221F] dark:text-[#F28B82] flex items-center gap-1 cursor-pointer select-none"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label
                htmlFor="new-contact-name"
                className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA5B4] mb-1"
              >
                Name
              </label>
              <input
                id="new-contact-name"
                type="text"
                maxLength={60}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contact name"
                className="w-full h-11 px-3.5 rounded-full bg-white dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:border-[#1A73E8] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="new-contact-beamid"
                className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA5B4] mb-1"
              >
                8-digit BeamID
              </label>
              <input
                id="new-contact-beamid"
                type="text"
                inputMode="numeric"
                value={formatBeamId(newBeamId)}
                onChange={(e) => setNewBeamId(sanitizeBeamIdDigits(e.target.value))}
                placeholder="0000 0000"
                className="w-full h-11 px-3.5 rounded-full bg-white dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] font-mono-tabular text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:border-[#1A73E8] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div
              className="flex items-center gap-2"
              role="radiogroup"
              aria-label="Fallback badge color"
            >
              {AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setNewAvatarId(preset.id)}
                  aria-label={`Select ${preset.label} avatar`}
                  aria-checked={newAvatarId === preset.id}
                  role="radio"
                  className={`w-8 h-8 rounded-full ${preset.bgClass} border-2 transition-transform cursor-pointer ${
                    newAvatarId === preset.id
                      ? 'border-[#1A73E8] dark:border-[#8AB4F8] scale-110'
                      : 'border-transparent'
                  }`}
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting || compressingNew}
              className="min-h-[44px] px-5 py-2 rounded-full bg-[#1A73E8] text-white text-sm font-medium hover:bg-[#1765CC] disabled:opacity-60 transition-colors cursor-pointer select-none"
            >
              {submitting ? 'Saving...' : 'Save'}
            </button>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-[#C5221F] dark:text-[#F28B82] font-medium">
              {formError}
            </p>
          )}
        </motion.form>
      )}

      <div className="mt-4 divide-y divide-[#EEF3FA] dark:divide-[#1E293B]">
        {filteredContacts.length === 0 ? (
          <div className="py-12 text-center px-4">
            <p className="text-sm font-medium text-[#3C4043] dark:text-[#CBD5E1]">
              {contacts.length === 0
                ? 'No contacts saved yet'
                : 'No matching contacts'}
            </p>
            <p className="mt-1 text-xs text-[#5F6368] dark:text-[#9AA5B4]">
              {contacts.length === 0
                ? 'Tap Add to save an 8-digit BeamID for one-tap calls.'
                : 'Try a different contact name.'}
            </p>
          </div>
        ) : (
          filteredContacts.map((contact) => {
            const isEditing = editingId === contact.id;
            const isBlocked = blockedBeamIds.has(contact.beamId);
            return (
              <div key={contact.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <AvatarBadge
                      name={isEditing ? editingName || contact.name : contact.name}
                      avatarId={isEditing ? editingAvatarId : contact.avatarId}
                      avatarDataUrl={
                        isEditing ? editingAvatarDataUrl : contact.avatarDataUrl
                      }
                      size="md"
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate">
                          {contact.name}
                        </p>
                        {isBlocked && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FCE8E6] dark:bg-[#491B1A] text-[10px] font-semibold text-[#C5221F] dark:text-[#F28B82] shrink-0">
                            Blocked
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4] font-mono-tabular">
                        {streamerMode ? maskBeamId() : formatBeamId(contact.beamId)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        isEditing ? setEditingId(null) : handleStartEdit(contact)
                      }
                      aria-label={
                        isEditing
                          ? `Cancel editing ${contact.name}`
                          : `Edit ${contact.name}`
                      }
                      className="min-h-[38px] min-w-[34px] rounded-full text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      {isEditing ? (
                        <X className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Pencil className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void (isBlocked
                          ? onUnblockBeamId(contact.beamId)
                          : onBlockBeamId(contact.beamId, contact.name))
                      }
                      aria-label={
                        isBlocked
                          ? `Unblock ${contact.name}`
                          : `Block ${contact.name}`
                      }
                      title={isBlocked ? 'Unblock number' : 'Block number'}
                      className={`min-h-[38px] min-w-[34px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isBlocked
                          ? 'bg-[#FCE8E6] text-[#C5221F] hover:bg-[#FAD2CF] dark:bg-[#491B1A] dark:text-[#F28B82] dark:hover:bg-[#5E2322]'
                          : 'text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#C5221F] dark:hover:text-[#F28B82] hover:bg-[#FCE8E6] dark:hover:bg-[#491B1A]'
                      }`}
                    >
                      {isBlocked ? (
                        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Ban className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteContact(contact.id)}
                      aria-label={`Delete ${contact.name}`}
                      className="min-h-[38px] min-w-[34px] rounded-full text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#C5221F] dark:hover:text-[#F28B82] hover:bg-[#FCE8E6] dark:hover:bg-[#491B1A] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => onCallContact(contact.beamId, 'audio')}
                      aria-label={`Voice call ${contact.name}`}
                      className="min-h-[40px] min-w-[40px] rounded-full bg-[#E6F4EA] dark:bg-[#143823] text-[#137333] dark:text-[#81C995] hover:bg-[#34A853] hover:text-white disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Phone className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => onCallContact(contact.beamId, 'video')}
                      aria-label={`Video call ${contact.name}`}
                      className="min-h-[40px] min-w-[40px] rounded-full bg-[#E8F0FE] dark:bg-[#182E50] text-[#1967D2] dark:text-[#8AB4F8] hover:bg-[#1A73E8] hover:text-white disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Video className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-3 p-3.5 rounded-2xl bg-[#F4F8FD] dark:bg-[#162033] border border-[#DCE7F5] dark:border-[#263449] space-y-3">
                    <div className="flex items-center gap-2">
                      <label htmlFor={`rename-${contact.id}`} className="sr-only">
                        Edit name for {contact.name}
                      </label>
                      <input
                        id={`rename-${contact.id}`}
                        type="text"
                        maxLength={60}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSaveEdit(contact);
                          } else if (e.key === 'Escape') {
                            setEditingId(null);
                          }
                        }}
                        autoFocus
                        className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-white dark:bg-[#0E1523] border border-[#1A73E8] text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={editFileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleEditAvatarFile(e)}
                          className="sr-only"
                          aria-label={`Upload custom avatar for ${contact.name}`}
                        />
                        <button
                          type="button"
                          disabled={compressingEdit}
                          onClick={() => editFileInputRef.current?.click()}
                          className="min-h-[34px] px-3 rounded-full bg-white dark:bg-[#1E293B] border border-[#DCE7F5] dark:border-[#2E3E56] hover:bg-[#E8F0FE] dark:hover:bg-[#26364D] text-xs font-medium text-[#1967D2] dark:text-[#8AB4F8] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {compressingEdit ? 'Processing...' : 'Change photo'}
                          </span>
                        </button>
                        {editingAvatarDataUrl && (
                          <button
                            type="button"
                            onClick={() => setEditingAvatarDataUrl(undefined)}
                            className="min-h-[34px] px-2.5 rounded-full bg-white dark:bg-[#1E293B] border border-[#FAD2CF] dark:border-[#6A2B2A] text-xs font-medium text-[#C5221F] dark:text-[#F28B82] flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-1.5"
                        role="radiogroup"
                        aria-label={`Fallback badge color for ${contact.name}`}
                      >
                        {AVATAR_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setEditingAvatarId(preset.id)}
                            aria-label={`Select ${preset.label} color`}
                            aria-checked={editingAvatarId === preset.id}
                            role="radio"
                            className={`w-6 h-6 rounded-full ${preset.bgClass} border-2 transition-transform cursor-pointer ${
                              editingAvatarId === preset.id
                                ? 'border-[#1A73E8] dark:border-[#8AB4F8] scale-110'
                                : 'border-transparent'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    {editError && (
                      <p role="alert" className="text-xs text-[#C5221F] dark:text-[#F28B82] font-medium">
                        {editError}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[36px] px-3.5 rounded-full bg-white dark:bg-[#1E293B] border border-[#DCE7F5] dark:border-[#2E3E56] text-xs font-medium text-[#5F6368] dark:text-[#CBD5E1] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit || compressingEdit}
                        onClick={() => void handleSaveEdit(contact)}
                        className="min-h-[36px] px-4 rounded-full bg-[#1A73E8] text-white text-xs font-medium hover:bg-[#1765CC] disabled:opacity-60 flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{savingEdit ? 'Saving...' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
