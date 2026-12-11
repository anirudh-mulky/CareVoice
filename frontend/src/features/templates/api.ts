import { api, type Schemas, unwrap } from "@/shared/api/client";

export const listTemplates = () => unwrap(api.GET("/api/v1/templates"));

export const getTemplate = (id: string, version?: number) =>
  unwrap(api.GET("/api/v1/templates/{template_id}", { params: { path: { template_id: id }, query: { version } } }));

/** A doctor confirms a native speaker checked this language of this template version. */
export const markTranslationChecked = (id: string, language: "kn" | "hi" | "ta", version: number) =>
  unwrap(
    api.POST("/api/v1/templates/{template_id}/translations/{language}/check", {
      params: { path: { template_id: id, language }, query: { version } },
    }),
  );

export type TemplateSave = Schemas["TemplateSave"];
export type ExtractedTemplate = Schemas["Template"];

/** Dictated template -> draft (nothing is saved). */
export const extractTemplate = (transcript: string) => unwrap(api.POST("/api/v1/templates/extract", { body: { transcript } }));

export const saveTemplate = (body: TemplateSave) => unwrap(api.POST("/api/v1/templates", { body }));
