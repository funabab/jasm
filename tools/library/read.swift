import AppKit
import Vision

let orientations: [(name: String, orientation: CGImagePropertyOrientation)] = [
  ("up", .up), ("cw", .right), ("ccw", .left),
]
let ENLARGE = 3
let LEAST_CONFIDENCE: Float = 0.29
let LEAST_LETTERS = 3
let LONGEST_WORDS = 160

func enlarged(_ picture: CGImage) -> CGImage {
  let width = picture.width * ENLARGE
  let height = picture.height * ENLARGE
  let canvas = CGContext(
    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
  canvas.interpolationQuality = .none
  canvas.draw(picture, in: CGRect(x: 0, y: 0, width: width, height: height))
  return canvas.makeImage()!
}

func textFound(in picture: CGImage, _ orientation: CGImagePropertyOrientation) -> (score: Double, words: [String]) {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .fast
  request.usesLanguageCorrection = false
  request.minimumTextHeight = 0.02
  try? VNImageRequestHandler(cgImage: picture, orientation: orientation, options: [:]).perform([request])

  let isUpright = orientation == .up
  let width = CGFloat(isUpright ? picture.width : picture.height)
  let height = CGFloat(isUpright ? picture.height : picture.width)
  var score = 0.0
  var words = [String]()
  for found in request.results ?? [] {
    guard let best = found.topCandidates(1).first, best.confidence > LEAST_CONFIDENCE else { continue }
    let letters = best.string.filter { $0.isLetter }.count
    let isWide = found.boundingBox.width * width > found.boundingBox.height * height * 1.2
    if letters >= LEAST_LETTERS && isWide {
      score += Double(letters) * Double(best.confidence)
      words.append(best.string)
    }
  }
  return (score, words)
}

func answer(_ line: String) {
  print(line)
  fflush(stdout)
}

while let path = readLine() {
  autoreleasepool {
    guard let file = NSImage(contentsOfFile: path),
      let picture = file.cgImage(forProposedRect: nil, context: nil, hints: nil)
    else {
      answer("\(path)\tbad")
      return
    }
    let large = enlarged(picture)
    let results = orientations.map { name, orientation -> String in
      let (score, words) = textFound(in: large, orientation)
      let text = words.joined(separator: " / ").replacingOccurrences(of: "\t", with: " ").prefix(LONGEST_WORDS)
      return "\(name)=\(String(format: "%.1f", score))|\(text)"
    }
    answer("\(path)\t\(results.joined(separator: "\t"))")
  }
}
