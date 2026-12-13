import { useQuery } from "@tanstack/react-query";
import type { PasskeyList } from "../gen/api";
import { api } from "./api";

/** Registered passkeys and the gateway's approval mode (shared cache key). */
export function usePasskeys() {
  return useQuery({
    queryKey: ["passkeys"],
    queryFn: () => api<PasskeyList>("/passkeys"),
    staleTime: 30_000,
  });
}
