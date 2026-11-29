/** How each step is staged: which device, where the camera leans in, and its floating note. */
import { CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";
import type { Copy, Story } from "./content";
import type { Device, SceneId } from "./Scenes";

type NoteSpec = { text: (c: Copy) => ReactNode; tone?: "plain" | "red" | "green"; place: string };

export type SceneMeta = {
  device: Device;
  /** Laptop window title. */
  window?: (s: Story) => string;
  /** Where the camera leans in while the step is on screen (a CSS transform-origin). */
  focus: string;
  /** A floating note beside the device, shown in the middle of the step. */
  note?: NoteSpec;
};

export const SCENE_META: Record<SceneId, SceneMeta> = {
  dictate: {
    device: "laptop",
    window: () => "New discharge · Dr. Priya",
    focus: "35% 70%",
    note: { text: (c) => c.notes.oneSentence, place: "right-[-2rem] bottom-[-1.5rem]" },
  },
  check: { device: "laptop", window: (s) => `Care card · ${s.name}`, focus: "40% 82%" },
  deliver: {
    device: "phone",
    focus: "50% 32%",
    note: { text: (c) => `${c.notes.carer} · ${c.story.carer}`, place: "left-[-9rem] top-[38%]" },
  },
  teachback: {
    device: "phone",
    focus: "50% 55%",
    note: {
      text: (c) => (
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="size-4 text-emerald-600" /> {c.notes.understood}
        </span>
      ),
      tone: "green",
      place: "right-[-10rem] top-[18%]",
    },
  },
  reminder: { device: "phone", focus: "50% 30%" },
  speak: { device: "phone", focus: "50% 58%" },
  alert: {
    device: "laptop",
    window: (s) => `Report · ${s.name} · day 3`,
    focus: "50% 30%",
    note: {
      text: (c) => (
        <>
          <span className="block font-semibold">{c.notes.heardAtOnce}</span>
          <span lang={c.story.patientLang}>{c.story.safety}</span>
        </>
      ),
      tone: "red",
      place: "left-[-3rem] bottom-[-2.5rem] max-w-64",
    },
  },
  outcomes: { device: "laptop", window: (s) => `Report · ${s.name} · what to send`, focus: "50% 50%" },
  record: { device: "laptop", window: (s) => `${s.name} · timeline`, focus: "30% 40%" },
};

