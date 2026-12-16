/** Browser-test stand-in for next/navigation (no router exists in a static fixture). */
export const useRouter = () => ({ refresh: () => { (window as unknown as { __refreshed: number }).__refreshed = ((window as unknown as { __refreshed?: number }).__refreshed ?? 0) + 1; }, push: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} });
export const usePathname = () => new URLSearchParams(location.search).get('path') ?? '/fixture';
export const useSearchParams = () => new URLSearchParams(location.search);
