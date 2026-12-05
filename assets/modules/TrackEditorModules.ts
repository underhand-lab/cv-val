import createEditorModule from '@modules/EditorModule';
import { TrackBallVideoPlugin } from './video/TrackBallVideoPlugin';
import { TrackBatVideoPlugin } from './video/TrackBatVideoPlugin';
import { TrackBallEditorPlugin } from './editor/TrackBallEditorPlugin';
import { TrackBatEditorPlugin } from './editor/TrackBatEditorPlugin';

export const EDIT_TRACK_BALL_MODULE = createEditorModule([new TrackBallVideoPlugin()], [TrackBallEditorPlugin], 'edit-track-ball', 'edit-track-ball');
export const EDIT_TRACK_BAT_MODULE = createEditorModule([new TrackBatVideoPlugin()], [TrackBatEditorPlugin], 'edit-track-bat', 'edit-track-bat');
