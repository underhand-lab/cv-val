import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';
import { createDesktopFrameReader } from '@cv-val-ui/gui/browser/desktop-video';
import { desktopCompatibility, type CompatibilitySession } from '@cv-val-ui/compat/desktop-session';
import type { useProcessor } from '@cv-val-ui/gui/hooks/useProcessor';
import type { VideoCore, VideoSessionInfo } from '@shared/video-core';

export function useWorkspaceVideoSession(
  core: VideoCore,
  loadVideo: ReturnType<typeof useProcessor>['loadVideo'],
  setProcessedData: Dispatch<SetStateAction<CVValData>>,
) {
  const openingFile = useRef<AbortController | undefined>(undefined);
  const videoSession = useRef<{
    id: string;
    diskProtocol: boolean;
    close(): void;
    pendingClose?: ReturnType<typeof setTimeout>;
  } | undefined>(undefined);
  const compatibilitySession = useRef<CompatibilitySession | undefined>(undefined);
  const pendingCompatibilityClose = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeCompatibility = useCallback(() => {
    const session = compatibilitySession.current;
    compatibilitySession.current = undefined;
    if (session) desktopCompatibility()?.close(session.id);
  }, []);
  useEffect(() => {
    clearTimeout(pendingCompatibilityClose.current);
    clearTimeout(videoSession.current?.pendingClose);
    return () => {
      // A Fast Refresh can reattach this effect while retaining the video and analysis.
      openingFile.current?.abort();
      const session = videoSession.current;
      if (session) session.pendingClose = setTimeout(() => session.close(), 0);
      pendingCompatibilityClose.current = setTimeout(closeCompatibility, 0);
    };
  }, [closeCompatibility]);
  const videoSource = useRef<Blob | undefined>(undefined);
  const loadVideoWithSource = useCallback(async (files: FileList | Blob[], data: CVValData, opened?: VideoSessionInfo | (() => Promise<VideoSessionInfo>)) => {
    const result = await loadVideo(files, data, async () => {
      const file = files[0];
      videoSession.current?.close();
      videoSession.current = undefined;
      const info = typeof opened === 'function' ? await opened() : opened ?? await core.video.open(file);
      const { id, width, height, fps, duration, frameCount, backend, decodingDevice, decodingOutput } = info;
      const metadata = { width, height, fps, duration, frameCount, backend, decodingDevice, decodingOutput, cacheDisabled: info.cacheDisabled, decoding: !info.complete, savedFrames: info.savedFrames };
      const reader = createDesktopFrameReader(core.video, info);

      if (file instanceof File) data.setName(file.name);
      data.setRawImgList(reader.images, 0);
      data.setVideoMetadata([metadata]);
      data.setFrameLeaseReader(reader.read);
      const frameTime = core.video.frameTime;
      if (frameTime) data.readFrameTime = index => frameTime(id, index);
      const update = (latest: Awaited<ReturnType<typeof core.video.info>>) => {
        if (latest.id !== id || videoSession.current?.id !== id) return;
        reader.images.length = latest.complete ? latest.frameCount : Math.max(reader.images.length, latest.frameCount);
        metadata.frameCount = reader.images.length;
        metadata.duration = latest.duration;
        metadata.decoding = !latest.complete;
        metadata.savedFrames = latest.savedFrames;
        setProcessedData(current => current.getRawImgList(0) === reader.images
          ? Object.assign(Object.create(Object.getPrototypeOf(current)), current) : current);
      };
      data.waitForVideo = async () => update(await core.video.wait(id));
      const detach = core.video.onUpdate(update);
      videoSession.current = { id, diskProtocol: !!info.frameToken, close() { detach(); reader.close(); } };
      void core.video.info(id).then(update).catch(console.error);
    });
    videoSource.current = files[0];
    return result;
  }, [core, loadVideo]);
  return { openingFile, videoSession, compatibilitySession, closeCompatibility, videoSource, loadVideoWithSource };
}
