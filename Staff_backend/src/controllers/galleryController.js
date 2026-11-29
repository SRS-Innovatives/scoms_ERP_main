/**
 * Staff — Photo Gallery Controller (view all albums, contribute photos to existing ones)
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, findList } = require('../../../shared');
const { attachFileLinks } = require('../../../shared/media/mediaUrl');

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_CAPTION = 200;
// Only raster photos. SVG is a document that can carry script, so a stored "image/svg+xml" could run when
// someone opens the picture's link; the same list of types the profile-photo upload accepts.
const IMAGE_URI = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

const validateImageData = (imageData) => {
  if (!imageData || typeof imageData !== 'string' || !IMAGE_URI.test(imageData)) {
    throw new ValidationError('The photo must be a PNG, JPEG or WebP image');
  }
  const approxBytes = (imageData.length * 3) / 4;
  if (approxBytes > MAX_IMAGE_BYTES) throw new ValidationError('Image is too large — please use a photo under 6MB');
};

const getAlbums = async (req, res, next) => {
  try {
    // The cover is the newest photo as a signed, cacheable LINK — it used to be that photo's whole
    // base64 image inline, so the album list grew by megabytes per album (the student app was fixed first).
    const albums = await prisma.galleryAlbum.findMany({
      where: { institutionId: req.institutionId },
      select: {
        id: true, title: true, description: true, category: true, createdAt: true,
        createdBy: { select: { firstName: true, lastName: true } },
        photos: { take: 1, orderBy: { createdAt: 'desc' }, select: { id: true } },
        _count: { select: { photos: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const covers = albums.filter((a) => a.photos[0]).map((a) => ({ id: a.photos[0].id }));
    await attachFileLinks(prisma, req, 'gallery', covers, 'url');
    const coverById = new Map(covers.map((c) => [c.id, c.url]));
    const shaped = albums.map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      category: a.category,
      createdBy: a.createdBy,
      createdAt: a.createdAt,
      photoCount: a._count.photos,
      coverImage: a.photos[0] ? coverById.get(a.photos[0].id) || null : null,
    }));
    return sendSuccess(res, shaped, 'Albums retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** One album's photos, newest first. With ?page=&limit= it is paged (the app); without, the whole album as before. */
const getAlbumPhotos = async (req, res, next) => {
  try {
    const { id } = req.params;
    const album = await prisma.galleryAlbum.findFirst({
      where: { id, institutionId: req.institutionId },
      select: { id: true, title: true, description: true, category: true, createdAt: true },
    });
    if (!album) throw new NotFoundError('Album not found');

    // Photos go out as cacheable links, not inline base64 (shared/media/mediaUrl.js)
    const { rows: photos, meta } = await findList(prisma.galleryPhoto, {
      where: { albumId: id },
      select: { id: true, caption: true, createdAt: true, uploadedBy: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
    }, req);
    await attachFileLinks(prisma, req, 'gallery', photos, 'imageData');
    return sendSuccess(res, { album, photos }, 'Album photos retrieved successfully', 200, meta);
  } catch (err) {
    next(err);
  }
};

const addPhoto = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { imageData } = req.body;
    validateImageData(imageData);
    const caption = typeof req.body.caption === 'string' ? req.body.caption.trim() : '';
    if (caption.length > MAX_CAPTION) throw new ValidationError(`The caption can be at most ${MAX_CAPTION} characters`);

    const album = await prisma.galleryAlbum.findFirst({ where: { id, institutionId: req.institutionId }, select: { id: true } });
    if (!album) throw new NotFoundError('Album not found');

    const photo = await prisma.galleryPhoto.create({
      data: { albumId: id, imageData, caption: caption || null, uploadedById: req.user.staffId || null },
      select: { id: true, caption: true, createdAt: true },
    });
    return sendSuccess(res, photo, 'Photo uploaded successfully', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getAlbums, getAlbumPhotos, addPhoto };
