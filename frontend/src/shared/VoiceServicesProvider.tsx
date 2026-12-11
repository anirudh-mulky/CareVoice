import { type ReactNode, useMemo } from "react";
import {
  speakOnServer,
  transcribeOnServer,
  useServerSpeech,
  type VoiceServices,
  VoiceServicesContext,
} from "./voiceServices";

/** Server speech-to-text and text-to-speech in real mode: patient pages through their link
 *  token, staff screens (no token) through the staff route. */
export function VoiceServicesProvider({ token, children }: { token?: string; children: ReactNode }) {
  const server = useServerSpeech();
  const value = useMemo<VoiceServices>(
    () => ({
      transcribe: server.stt ? transcribeOnServer(token) : undefined,
      speak: server.tts ? speakOnServer(token) : undefined,
    }),
    [server.stt, server.tts, token],
  );
  return <VoiceServicesContext.Provider value={value}>{children}</VoiceServicesContext.Provider>;
}
