/**
 * The talk pictures anyone may open (owner-approved 2026-12-28).
 *
 * The move to Azure put the talks' pictures in the private `speakerevents`
 * container, so the Speaking page could not show them. That container also
 * holds the Ambassador page's attachments, some of them other people's
 * (ambassador/files.js), so it stays private, and public-media.js serves from
 * it the files named below and nothing else. A new talk's picture is never
 * added here: it is linked from the Image Gallery or from its own site.
 *
 * Each is the one picture the Speaking page shows for a talk that was public
 * on 2026-12-28. This list opens a file to everyone, so adding to it is the
 * owner's decision. The browser asks for a file by its name with the
 * characters the media route refuses replaced (`servablePath`), as
 * frontend/src/lib/legacyImageUrl.js works it out from the stored address.
 */
import { servablePath } from './legacy-storage.js';

export const TALK_PICTURE_CONTAINER = 'speakerevents';

export const OPEN_TALK_PICTURES = Object.freeze([
  'BEK2Yrg1kY9xIFiY7tKs/eventImageUrl/3OeMO4oPJS5onlFAHJJE-commdays_aguas_mx_2025.jpeg',
  'KrOgjBdCJG8gj6cw2Mlu/eventImageUrl/2sSyHXNcG4OZ5QPTDuZK-atl_cloud_conf_20025.jpg',
  'Y8URsmOJa7MNLf8Ms9Ze/eventImageUrl/szTuuEJCp6BBCYvLEBcx-ca_cloud_sum_2025.jpg',
  'a0PNdP28uH4iCP7hY2yc/eventImageUrl/EquEDPkC2zdQXsBJs0Eu-azure_commander.png',
  'database/BEK2Yrg1kY9xIFiY7tKp/images/JkS0qlxr52DMeIJ3zh0j-Speaker-announcment-MCT-Summit-2026_Page_1.png',
  'database/BEK2Yrg1kY9xIFiY7tKq/images/W7zaASqEEYdtrFkBiJwG-MLCon Badge.png',
  'database/BEK2Yrg1kY9xIFiY7tKr/images/4Tqw2rhhfRNyKorPyRel-Simplilearn Badge.png',
  'database/event-20493/images/02T91PfuoX6l5W5UD6Ir-LATAM 1400.jpeg',
  'database/event-20546/images/yBh2blXY7yGMRbyHVVYl-IMG_0600.JPG',
  'database/event-21024/images/KHaeynTuRiBFM3zREaab-JLZjIHXHWYVOZFltVjP6-vibe_portfolio.png',
  'database/event-22291/images/6fiyvzGXAVEeBaGcc1vT-Untitled.png',
  'database/event-22833/images/dx7rouDsX5oRxUWTieMG-Untitled.png',
  'database/event-23279/images/0BSddrxMwhGmWaoEePUa-zero-trust-for-the-ai-era-securing-todays-cloud-_patino_1178639_banner.jpeg',
  'database/ybHHlsHxfsTBFDk5JyJl/images/f8KL6mqaqXeKKb1lNXgy-zero-trust-for-the-ai-era-securing-todays-cloud-_patino_1087174_banner.jpeg',
  'event-1779745220545/images/event-image.jpg',
  'jBPY0zu8YBIAM5twXDTk/eventImageUrl/FrEznWX6cGZE7JH89UOn-mct_japan_2025.jpeg',
  'oc7OFLkv33D56G58p1xS/eventImageUrl/x3Q0CbrJUxQse6syYVAJ-azure_and_ai.png',
]);

const STORED_NAMES = new Map(OPEN_TALK_PICTURES.map((name) => [servablePath(name), name]));

/** The stored name of a talk picture anyone may open, or null for every other file. */
export const openTalkPicture = (container, blobPath) =>
  container === TALK_PICTURE_CONTAINER ? (STORED_NAMES.get(blobPath) ?? null) : null;
