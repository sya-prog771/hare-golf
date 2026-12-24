"""MediaPipe の手・全身・顔の検出モデル (Apache-2.0, Google) を、engine.js が読む JSON に変換して model/ に置く。
使い方: pip install tflite numpy && python3 tools/build-model.py
重みは元のまま（float16）で、計算グラフの書き方だけを変えている。"""
import base64, io, json, os, urllib.request, zipfile
import numpy as np, tflite
URL = 'https://storage.googleapis.com/mediapipe-models/%s/float16/1/%s.task'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'model')
OPN = {v: k for k, v in vars(tflite.BuiltinOperator).items() if isinstance(v, int)}
ACT = {0: None, 1: 'relu', 3: 'relu6'}
NAMES = {'hand': 'Hand', 'pose': 'Pose', 'face': 'Face', 'touc': 'Interactive Segmenter (magic_touch)'}
OPT = {'CONV_2D': tflite.Conv2DOptions, 'DEPTHWISE_CONV_2D': tflite.DepthwiseConv2DOptions, 'MAX_POOL_2D': tflite.Pool2DOptions, 'ADD': tflite.AddOptions,
       'FULLY_CONNECTED': tflite.FullyConnectedOptions, 'RESIZE_BILINEAR': tflite.ResizeBilinearOptions, 'CONCATENATION': tflite.ConcatenationOptions, 'MEAN': tflite.ReducerOptions, 'DEPTH_TO_SPACE': tflite.DepthToSpaceOptions}
DT = {tflite.TensorType.FLOAT32: 'f4', tflite.TensorType.FLOAT16: 'f2', tflite.TensorType.INT32: 'i4'}

def convert(buf, name, low=0):  # low: 入力の明るさの下限（0〜1 か -1〜1）
    m = tflite.Model.GetRootAs(buf, 0); g = m.Subgraphs(0)
    const, alias, ops, blob, used = {}, {}, [], bytearray(), {}
    for i in range(g.TensorsLength()):
        t = g.Tensors(i); b = m.Buffers(t.Buffer())
        if b.DataLength():
            const[i] = b.DataAsNumpy().tobytes() and np.frombuffer(b.DataAsNumpy().tobytes(), DT[t.Type()]).reshape(t.ShapeAsNumpy() if t.ShapeLength() else ())
    for i in range(g.OperatorsLength()):
        o = g.Operators(i); c = m.OperatorCodes(o.OpcodeIndex()); k = OPN[max(c.BuiltinCode(), c.DeprecatedBuiltinCode())]
        ins, out = [alias.get(int(x), int(x)) for x in o.InputsAsNumpy()], [int(x) for x in o.OutputsAsNumpy()]
        if k == 'DEQUANTIZE': alias[out[0]] = ins[0]; continue
        a = {}
        if k in OPT and o.BuiltinOptions():
            q = OPT[k](); q.Init(o.BuiltinOptions().Bytes, o.BuiltinOptions().Pos)
            if hasattr(q, 'FusedActivationFunction'): a['act'] = ACT[q.FusedActivationFunction()]
            if hasattr(q, 'StrideW'): a['stride'] = [q.StrideH(), q.StrideW()]; a['pad'] = 'valid' if q.Padding() else 'same'
            if hasattr(q, 'FilterWidth'): a['size'] = [q.FilterHeight(), q.FilterWidth()]
            if hasattr(q, 'AlignCorners'): a['align'] = bool(q.AlignCorners()); a['half'] = bool(q.HalfPixelCenters())
            if hasattr(q, 'Axis'): a['axis'] = q.Axis()
            if hasattr(q, 'BlockSize'): a['block'] = q.BlockSize()
            if hasattr(q, 'KeepDims'): a['keep'] = bool(q.KeepDims())
        if k in ('PAD', 'RESIZE_BILINEAR', 'MEAN', 'RESHAPE'):  # 整数の引数は属性にする
            if k == 'RESHAPE': a['shape'] = [int(x) for x in g.Tensors(out[0]).ShapeAsNumpy()]
            else: a['arg'] = np.asarray(const[ins[1]]).tolist()
            ins = ins[:1]
        for x in ins:
            if x in const and x not in used:
                w = const[x].astype('<f2'); used[x] = [list(w.shape), len(blob) // 2]; blob += w.tobytes()
        ops.append([k, ins, out[0], a])
    r = dict(low=low, source='MediaPipe ' + NAMES[name[:4]] + (' float32/1' if name[:4] == 'touc' else ' Landmarker float16/1') + ', Apache-2.0, Google. Converted from TFLite to JSON; weights unchanged.',
             input=[int(g.Inputs(0)), int(g.Tensors(g.Inputs(0)).ShapeAsNumpy()[1])], outputs=[int(x) for x in g.OutputsAsNumpy()], consts=used, ops=ops,
             float16_base64=base64.b64encode(blob).decode())
    p = os.path.join(OUT, name); json.dump(r, open(p, 'w')); print(name, os.path.getsize(p), 'bytes')

os.makedirs(OUT, exist_ok=True)
TOUCH = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite'
def task(folder, name):
    return zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(URL % (folder + '/' + name, name)).read()))
z = task('hand_landmarker', 'hand_landmarker')
convert(z.read('hand_detector.tflite'), 'hand-detector.json')
convert(z.read('hand_landmarks_detector.tflite'), 'hand-landmark.json')
convert(task('pose_landmarker', 'pose_landmarker_full').read('pose_landmarks_detector.tflite'), 'pose-landmark.json')
z = task('face_landmarker', 'face_landmarker')
convert(z.read('face_detector.tflite'), 'face-detector.json', -1)
convert(z.read('face_landmarks_detector.tflite'), 'face-landmark.json')
convert(urllib.request.urlopen(TOUCH).read(), 'touch-segment.json')
