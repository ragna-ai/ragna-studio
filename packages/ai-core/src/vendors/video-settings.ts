export const videoResolutions = ['720p', '1080p'] as const;
export type VideoResolution = (typeof videoResolutions)[number];
