import { useQuery } from '@tanstack/react-query';
import { fetchDriverToday } from './services/driverService';

/**
 * Whether the signed-in staff member is linked to a bus as its driver (the Driver area shows only
 * then). Shares its cache with the Driver screen; any error (no transport module, older server)
 * simply means "not a driver".
 */
export function useIsDriver(moduleVisible: boolean): boolean {
  const q = useQuery({
    queryKey: ['driver', 'today'],
    queryFn: fetchDriverToday,
    enabled: moduleVisible,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return moduleVisible && !!q.data?.isDriver;
}
