# Speech models

`npm run models` downloads two streaming recognisers here (about 530 MB): a small one for partial words and pauses, a large one for the final text. Both run on the CPU, on this machine. `bash scripts/fetch-models.sh small` gets only the small one (60 MB).

They come from the sherpa-onnx release page and carry their own licences: check them before redistributing. Without them Chalk uses the browser's speech recognition.
