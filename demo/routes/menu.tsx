import { Link } from 'expo-router';
import { Pressable, View } from 'react-native';
import { AppScreen } from '@/components/app-screen';
import { AppText } from '@/components/app-text';
import { themeKeys, themeNames } from '@/theme/tokens';
import { useAppTheme, useAppThemeState } from '@/theme/use-app-theme';

export default function Menu() {
  const theme = useAppTheme();
  const { selectTheme, savedThemeKey } = useAppThemeState();
  const card = { padding: 16, backgroundColor: theme.surface, borderRadius: 12 };

  return (
    <AppScreen scrollable>
      {([
        ['/treatment-plan', 'Treatment Plan'],
        ['/edit-times', 'Edit IN/OUT Times'],
        ['/statistics', 'Statistics'],
        ['/help', 'Help'],
      ] as const).map(([href, title]) => (
        <Link key={href} href={href} asChild>
          <Pressable style={card}><AppText>{title}</AppText></Pressable>
        </Link>
      ))}
      <AppText variant="heading">Preview themes</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {themeKeys.map((key) => (
          <Pressable key={key} style={card} onPress={() => void selectTheme(key)}>
            <AppText>{savedThemeKey === key ? '✓ ' : ''}{themeNames[key]}</AppText>
          </Pressable>
        ))}
      </View>
    </AppScreen>
  );
}
