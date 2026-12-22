/** Text in which web addresses can be tapped. */

import { Linking, Text, type TextProps } from 'react-native';
import { colors } from './theme';

const ADDRESS = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])/;

export function LinkText({ children, ...props }: Omit<TextProps, 'children'> & { children: string }) {
  return (
    <Text {...props}>
      {children.split(ADDRESS).map((part, index) =>
        // split() puts what the pattern caught at the odd places.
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
