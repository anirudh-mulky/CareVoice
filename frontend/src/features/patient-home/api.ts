import { api, unwrap } from "@/shared/api/client";

const path = (token: string) => ({ params: { path: { token } } });

export const getPatientHome = (token: string) => unwrap(api.GET("/api/v1/patient/{token}", path(token)));

export const getMessages = (token: string) => unwrap(api.GET("/api/v1/patient/{token}/messages", path(token)));

export const markPlayed = async (token: string, messageId: string) => {
  await api.POST("/api/v1/patient/{token}/messages/{message_id}/played", {
    params: { path: { token, message_id: messageId } },
  });
};

export const getDemoLinks = () => unwrap(api.GET("/api/v1/delivery/demo-links"));

export const getTeachback = (token: string) => unwrap(api.GET("/api/v1/patient/{token}/teachback", path(token)));

export const answerTeachback = (token: string, transcript: string, language?: string) =>
  unwrap(api.POST("/api/v1/patient/{token}/teachback", { ...path(token), body: { transcript, language } }));

export const getTodayReminders = (token: string) => unwrap(api.GET("/api/v1/patient/{token}/reminders/today", path(token)));

/** The patient or carer took a medicine dose. */
export const markTaken = (token: string, jobId: string) =>
  unwrap(api.POST("/api/v1/patient/{token}/reminders/{job_id}/taken", { params: { path: { token, job_id: jobId } } }));

export const changeLanguage = (token: string, body: { language?: string; spoken?: string }) =>
  unwrap(api.PUT("/api/v1/patient/{token}/language", { ...path(token), body }));

/** Web push: the server's public key (null when push is off), and this phone's subscription. */
export const getPushKey = (token: string) => unwrap(api.GET("/api/v1/patient/{token}/push", path(token)));

export const savePush = async (token: string, body: { endpoint: string; keys: { p256dh: string; auth: string } }) => {
  const { response } = await api.POST("/api/v1/patient/{token}/push", { ...path(token), body });
  if (!response.ok) throw new Error(`Could not save reminders (${response.status})`);
};
