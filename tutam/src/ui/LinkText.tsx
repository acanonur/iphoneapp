/** Text in which web addresses can be tapped. */

import { Linking, Text, type TextProps } from 'react-native';
import { withoutTrailing } from '../import/links';
import { colors } from './theme';

const ADDRESS = /(https?:\/\/[^\s<>"]+)/;

/** "See https://example.com/soup." -> the words, the address, the words behind it, and so on by turns. */
function pieces(text: string): string[] {
  const parts = text.split(ADDRESS);
  for (let i = 1; i < parts.length; i += 2) {
    const address = withoutTrailing(parts[i]!);
    parts[i + 1] = parts[i]!.slice(address.length) + parts[i + 1]!;
    parts[i] = address;
  }
  return parts;
}

export function LinkText({ children, ...props }: Omit<TextProps, 'children'> & { children: string }) {
  return (
    <Text {...props}>
      {pieces(children).map((part, index) =>
        index % 2 === 1 ? (
          <Text
            key={index}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(part).catch(() => undefined)}
            style={{ color: colors.accentText, textDecorationLine: 'underline' }}
          >
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}
