import { useAuth } from '../context/AuthContext';
import { AppLanguage, useLanguage } from '../context/LanguageContext';

const LANG_OPTIONS: Array<{
  code: AppLanguage;
  label: string;
  nativeName: string;
}> = [
  { code: 'uk', label: 'UA', nativeName: 'Українська' },
  { code: 'en', label: 'EN', nativeName: 'English' },
  { code: 'ru', label: 'RU', nativeName: 'Русский' },
];

interface GameLanguageSwitcherProps {
  disabled?: boolean;
}

export function GameLanguageSwitcher({
  disabled = false,
}: GameLanguageSwitcherProps) {
  const { user, updateProfile } = useAuth();
  const { lang, setLang, t } = useLanguage();

  const handleSelect = (code: AppLanguage) => {
    if (code === lang || disabled) return;
    setLang(code);
    if (user) {
      void updateProfile({ lang: code }).catch(() => undefined);
    }
  };

  return (
    <div
      className="lang-segmented-pill"
      role="radiogroup"
      aria-label={t.navLanguageAria}
    >
      {LANG_OPTIONS.map((option) => {
        const isActive = option.code === lang;
        return (
          <button
            key={option.code}
            type="button"
            role="radio"
            aria-checked={isActive}
            disabled={disabled}
            title={option.nativeName}
            className={`lang-segmented-btn font-mono ${isActive ? 'active' : ''}`}
            onClick={() => handleSelect(option.code)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
