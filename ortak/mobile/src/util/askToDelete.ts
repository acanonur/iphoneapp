import { Alert } from 'react-native';
import { useStore } from '../store/useStore.js';

/** Nothing goes without this question, which also says when others lose it too. */
export function askToDelete(question: string, what: string, onDelete: () => void, label = 'Delete'): void {
  const { alone, link } = useStore.getState();
  const goesForAll = !alone && !link.shutOut;
  Alert.alert(question, goesForAll ? `${what}\n\nIt goes for everybody in the project.` : what, [
    { text: 'Cancel', style: 'cancel' },
    { text: label, style: 'destructive', onPress: onDelete },
  ]);
}
