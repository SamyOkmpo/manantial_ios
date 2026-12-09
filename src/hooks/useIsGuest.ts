import { useSession } from "./useSession";

export function useIsGuest() {
  const { user } = useSession();
  return user?.is_anonymous === true;
}
