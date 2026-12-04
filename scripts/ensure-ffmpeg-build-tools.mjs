import { prepareFFmpegBuildTools } from './ffmpeg-build-tools.mjs';

prepareFFmpegBuildTools();
console.log(`FFmpeg build tools are ready for ${process.platform}-${process.arch}`);
