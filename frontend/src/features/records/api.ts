import { api, type Schemas, unwrap } from "@/shared/api/client";

export type PatientRecords = Schemas["PatientRecords"];
export type Update = Schemas["Update"];

const stayPath = (discharge_id: string) => ({ params: { path: { discharge_id } } });

export const getMyRecords = (token: string) =>
  unwrap(api.GET("/api/v1/patient/{token}/records", { params: { path: { token } } }));

export const myFileUrl = (token: string, postId: string) => `/api/v1/patient/${token}/records/files/${postId}`;

export const getProfile = (dischargeId: string) =>
  unwrap(api.GET("/api/v1/records/discharges/{discharge_id}", stayPath(dischargeId)));

export const sendPost = (dischargeId: string, body: Schemas["NewPost"]) =>
  unwrap(api.POST("/api/v1/records/discharges/{discharge_id}/posts", { ...stayPath(dischargeId), body }));

export const removePost = async (dischargeId: string, postId: string) => {
  const { response } = await api.DELETE("/api/v1/records/discharges/{discharge_id}/posts/{post_id}", {
    params: { path: { discharge_id: dischargeId, post_id: postId } },
  });
  if (!response.ok) throw new Error(`Could not remove the post (${response.status})`);
};

export const staffFileUrl = (dischargeId: string, postId: string) =>
  `/api/v1/records/discharges/${dischargeId}/posts/${postId}/file`;
