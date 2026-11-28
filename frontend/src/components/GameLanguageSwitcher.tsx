import { Globe, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';

const LANG_OPTIONS: Array<{ code: AppLanguage; label: string; title: string }> =
  [
    { code: 'uk', label: 'UA', title: 'Українська' },
    { code: 'en', label: 'EN', title: 'English' },
    { code: 'ru', label: 'RU', title: 'Русский' },
  ];

interface GameLanguageSwitcherProps {
  disabled?: boolean;
  isLoading?: boolean;
}

export function GameLanguageSwitcher({
  disabled = false,
  isLoading = false,
}: GameLanguageSwitcherProps) {
  const { user, updateProfile } = useAuth();
  const { lang, setLang } = useLanguage();

  const handleSelect = (code: AppLanguage) => {
    if (code === lang || disabled) return;
    setLang(code);
    if (user) {
      void updateProfile({ lang: code }).catch(() => undefined);
    }
  };

  return (
    <div
      className="game-lang-switcher"
      role="group"
      aria-label="Game language switcher"
    >
      <span className="game-lang-icon" aria-hidden="true">
        {isLoading ? (
          <Loader2 size={14} className="spin-icon" />
        ) : (
          <Globe size={14} />
        )}
      </span>
      {LANG_OPTIONS.map((option) => {
        const isActive = lang === option.code;
        return (
          <button
            key={option.code}
            type="button"
            className={`game-lang-btn ${isActive ? 'active' : ''}`}
            disabled={disabled}
            aria-pressed={isActive}
            title={option.title}
            onClick={() => handleSelect(option.code)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
