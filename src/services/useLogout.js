import { Alert, Platform } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
export function useLogout() {
  const { logout } = useAuth();
  const toast = useToast();
  const confirmLogout = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      return window.confirm('בטוח שאתה רוצה להתנתק?');
    }

    return new Promise((resolve) => {
      Alert.alert('התנתקות', 'בטוח שאתה רוצה להתנתק?', [
        { text: 'ביטול', style: 'cancel', onPress: () => resolve(false) },
        { text: 'התנתק', style: 'destructive', onPress: () => resolve(true) },
      ]);
    });
  };

  const handleLogout = async () => {
    const shouldLogout = await confirmLogout();
    if (!shouldLogout) return;

    try {
      await logout();
    } catch (e) {
      console.log('Logout failed:', e);
      toast.error('לא הצלחנו להתנתק, נסה שוב');
    }
  };

  return handleLogout;
}
