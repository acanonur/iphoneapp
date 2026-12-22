/** "2 shared recipes are waiting", with a way to look at them and one to be rid of them. */

import { Alert, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../store/useStore';
import { Button, IconButton } from '../ui/components';
import { CloseIcon } from '../ui/icons';
import { colors, radius, spacing, type } from '../ui/theme';
import { useInbox } from './inbox';

export function WaitingLine() {
  const router = useRouter();
  const t = useT();
  const items = useInbox((s) => s.items);
  const remove = useInbox((s) => s.remove);
  const [first] = items;
  if (!first) return null;

  function discard() {
    Alert.alert(t('home.shared.delete.title'), t('home.shared.delete.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('edit.shared.delete'), style: 'destructive', onPress: () => items.forEach((item) => remove(item.id)) },
    ]);
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        paddingLeft: spacing.lg,
        marginBottom: spacing.md,
        borderRadius: radius.lg,
        backgroundColor: colors.markSoft,
      }}
    >
      <Text style={[type.subheading, { flex: 1 }]}>
        {items.length === 1 ? t('home.shared.one') : t('home.shared.many', { count: items.length })}
      </Text>
      <Button
        label={t('home.shared.open')}
        onPress={() => router.push({ pathname: '/edit/[id]', params: { id: 'new', shared: first.id } })}
        style={{ minHeight: 40, paddingHorizontal: spacing.lg }}
      />
      <IconButton label={t('home.shared.delete')} tone="plain" size={40} onPress={discard}>
        <CloseIcon size={18} color={colors.textMuted} />
      </IconButton>
    </View>
  );
}
