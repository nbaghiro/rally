import type { ReactNode } from "react";

import { NotFound } from "@/not-found.tsx";

// Development builds only: in a store build the dev screen and what it imports aren't bundled.
const Screen: () => ReactNode = __DEV__
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require("@/dev.tsx") as { Dev: () => ReactNode }).Dev
    : NotFound;

export default Screen;
