import { themeColors, themeKeys, themeNames } from '@/theme/tokens';
import { useAppThemeState } from '@/theme/use-app-theme';

export default function Themes() {
  const { selectTheme, savedThemeKey } = useAppThemeState();
  return <div className="form-page">
    <div className="group">
      {themeKeys.map(key => (
        <button className="row" key={key} aria-pressed={savedThemeKey === key}
          onClick={() => void selectTheme(key)}>
          <i style={{ background: themeColors(key, 'light').primary }} />
          <span>{themeNames[key]}</span>{savedThemeKey === key && '✓'}
        </button>
      ))}
    </div>
    <small>All themes are available for this demo session.</small>
  </div>;
}
