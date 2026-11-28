import { FormEvent, useEffect, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Loader2,
  LogIn,
  PlusCircle,
  Users,
  X,
} from 'lucide-react';
import { GameLanguageSwitcher } from './GameLanguageSwitcher';
import { AppLanguage, TranslationDictionary, useLanguage } from '../context/LanguageContext';
import { MultiplayerMode, useMultiplayer } from '../context/MultiplayerContext';
import type { ImageGameCategory } from '../pages/ImageGameTest';

export function mapMultiplayerError(
  code: string | undefined,
  t: TranslationDictionary,
): string {
  switch (code) {
    case 'INVALID_LOBBY_CODE':
      return t.mpErrInvalidCode;
    case 'LOBBY_NOT_FOUND':
      return t.mpErrLobbyNotFound;
    case 'LOBBY_FULL':
      return t.mpErrLobbyFull;
    case 'GAME_ALREADY_STARTED':
      return t.mpErrGameAlreadyStarted;
    case 'GUESS_COOLDOWN':
      return t.mpErrGuessCooldown;
    case 'KICKED_FROM_LOBBY':
      return t.mpErrKicked;
    case 'ROUND_GENERATION_FAILED':
      return t.mpErrRoundFailed;
    case 'SOCKET_DISCONNECTED':
      return t.mpErrDisconnected;
    default:
      return t.mpErrGeneric;
  }
}

interface PlayTogetherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLobbyEntered: () => void;
}

const ROUNDS_OPTIONS = [3, 5, 10, 15, 20];

export function PlayTogetherModal({
  isOpen,
  onClose,
  onLobbyEntered,
}: PlayTogetherModalProps) {
  const { lang, t } = useLanguage();
  const { isConnected, createLobby, joinLobby } = useMultiplayer();

  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [mode, setMode] = useState<MultiplayerMode>('text');
  const [imageCategory, setImageCategory] =
    useState<ImageGameCategory>('characters');
  const [roundsCount, setRoundsCount] = useState<number>(5);
  const [maxPlayers, setMaxPlayers] = useState<number>(8);
  const [stepTimeSec, setStepTimeSec] = useState<number>(15);
  const [clueLang, setClueLang] = useState<AppLanguage>(lang);
  const [joinCode, setJoinCode] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setClueLang(lang);
  }, [lang]);

  useEffect(() => {
    if (isOpen) {
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleModeChange = (nextMode: MultiplayerMode) => {
    setMode(nextMode);
    setStepTimeSec(nextMode === 'image' ? 10 : 15);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await createLobby({
        mode,
        imageCategory,
        roundsCount,
        stepTimeSec,
        maxPlayers,
        language: clueLang,
      });
      if (!res.ok) {
        setError(mapMultiplayerError(res.error, t));
        return;
      }
      onClose();
      onLobbyEntered();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      setError(t.mpErrInvalidCode);
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      const res = await joinLobby(cleaned);
      if (!res.ok) {
        setError(mapMultiplayerError(res.error, t));
        return;
      }
      setJoinCode('');
      onClose();
      onLobbyEntered();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="mp-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mp-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal-header">
          <div className="auth-modal-brand">
            <Users size={20} />
            <h2 id="mp-modal-title">{t.mpModalTitle}</h2>
          </div>
          <div className="modal-header-actions">
            <GameLanguageSwitcher />
            <button
              type="button"
              className="modal-close-btn"
              aria-label={t.modalCloseBtn}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="mp-modal-tabs">
          <button
            type="button"
            className={`mp-modal-tab ${tab === 'create' ? 'active' : ''}`}
            onClick={() => {
              setTab('create');
              setError(null);
            }}
          >
            <PlusCircle size={16} />
            <span>{t.mpTabCreate}</span>
          </button>
          <button
            type="button"
            className={`mp-modal-tab ${tab === 'join' ? 'active' : ''}`}
            onClick={() => {
              setTab('join');
              setError(null);
            }}
          >
            <LogIn size={16} />
            <span>{t.mpTabJoin}</span>
          </button>
        </div>

        {!isConnected && (
          <div className="mp-status-banner">
            <Loader2 size={15} className="spin-icon" />
            <span>{t.mpConnectingSocket}</span>
          </div>
        )}

        {error && (
          <div className="auth-error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        {tab === 'create' ? (
          <form className="mp-form" onSubmit={(e) => void handleCreate(e)}>
            <div className="mp-field">
              <label className="mp-label">{t.mpModeLabel}</label>
              <div className="mp-mode-grid">
                <button
                  type="button"
                  className={`mp-mode-card ${mode === 'text' ? 'active' : ''}`}
                  onClick={() => handleModeChange('text')}
                >
                  <FileText size={20} />
                  <strong>{t.mpModeText}</strong>
                  <span>{t.mpModeTextHint}</span>
                </button>
                <button
                  type="button"
                  className={`mp-mode-card ${mode === 'image' ? 'active' : ''}`}
                  onClick={() => handleModeChange('image')}
                >
                  <ImageIcon size={20} />
                  <strong>{t.mpModeImage}</strong>
                  <span>{t.mpModeImageHint}</span>
                </button>
              </div>
            </div>

            {mode === 'image' && (
              <div className="mp-field">
                <label className="mp-label">{t.mpImageCategoryLabel}</label>
                <div className="mp-pill-group">
                  {(
                    [
                      { id: 'characters', label: t.imgCategoryCharacters },
                      { id: 'female', label: t.imgCategoryFemale },
                      { id: 'male', label: t.imgCategoryMale },
                    ] as Array<{ id: ImageGameCategory; label: string }>
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={`mp-option-pill ${imageCategory === cat.id ? 'active' : ''}`}
                      onClick={() => setImageCategory(cat.id)}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mp-field">
              <label className="mp-label">{t.mpRoundsLabel}</label>
              <div className="mp-pill-group">
                {ROUNDS_OPTIONS.map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={`mp-option-pill ${roundsCount === count ? 'active' : ''}`}
                    onClick={() => setRoundsCount(count)}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="mp-two-col">
              <div className="mp-field">
                <label className="mp-label" htmlFor="mp-max-players">
                  {t.mpMaxPlayersLabel}: <strong>{maxPlayers}</strong>
                </label>
                <input
                  id="mp-max-players"
                  type="range"
                  min={2}
                  max={10}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Number(e.target.value))}
                  className="mp-range"
                />
              </div>

              <div className="mp-field">
                <label className="mp-label" htmlFor="mp-step-time">
                  {t.mpStepTimeLabel}
                </label>
                <input
                  id="mp-step-time"
                  type="number"
                  min={5}
                  max={60}
                  value={stepTimeSec}
                  onChange={(e) =>
                    setStepTimeSec(
                      Math.min(60, Math.max(5, Number(e.target.value) || 10)),
                    )
                  }
                  className="profile-input compact"
                />
              </div>
            </div>

            {mode === 'text' && (
              <div className="mp-field">
                <label className="mp-label">{t.mpClueLangLabel}</label>
                <div className="mp-pill-group">
                  {(
                    [
                      { code: 'uk', label: 'UA' },
                      { code: 'en', label: 'EN' },
                      { code: 'ru', label: 'RU' },
                    ] as Array<{ code: AppLanguage; label: string }>
                  ).map((item) => (
                    <button
                      key={item.code}
                      type="button"
                      className={`mp-option-pill ${clueLang === item.code ? 'active' : ''}`}
                      onClick={() => setClueLang(item.code)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="game-btn primary mp-submit-btn"
              disabled={!isConnected || isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={16} className="spin-icon" />
                  {t.mpCreatingBtn}
                </>
              ) : (
                <>
                  <PlusCircle size={16} />
                  {t.mpCreateBtn}
                </>
              )}
            </button>
          </form>
        ) : (
          <form className="mp-form" onSubmit={(e) => void handleJoin(e)}>
            <div className="mp-field">
              <label className="mp-label" htmlFor="mp-join-code">
                {t.mpCodeLabel}
              </label>
              <input
                id="mp-join-code"
                type="text"
                autoFocus
                maxLength={6}
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9]/g, '')
                      .slice(0, 6),
                  )
                }
                placeholder={t.mpCodePlaceholder}
                className="profile-input mp-code-input"
              />
            </div>

            <button
              type="submit"
              className="game-btn primary mp-submit-btn"
              disabled={!isConnected || isSubmitting || joinCode.trim().length < 6}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={16} className="spin-icon" />
                  {t.mpJoiningBtn}
                </>
              ) : (
                <>
                  <LogIn size={16} />
                  {t.mpJoinBtn}
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
