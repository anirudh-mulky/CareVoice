import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

// Screens load on demand (lazy routes), which can take over the default 1 s on a busy machine.
// Waiting longer only slows a test that is failing anyway; passing tests finish as soon as they can.
configure({ asyncUtilTimeout: 5000 });
