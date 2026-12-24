// A file for FormData on the phone app.
//
// The app's global fetch is expo/fetch (Expo installs it by default). It cannot send React Native's old
// { uri, name, type } file parts and fails with "Unsupported FormDataPart implementation". It sends any part that
// has a bytes() method, using its name / type for the multipart headers, so the file is read from its uri here.
// Web keeps appending a real Blob / File as before.
import { File } from "expo-file-system";

export function nativeFilePart(uri: string, name: string, type?: string | null): any {
  return {
    name: name || "file",
    type: type || "application/octet-stream",
    bytes: () => new File(uri).bytes(),
  };
}
