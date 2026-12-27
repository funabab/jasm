// Reads text in pictures of games, upright and turned a quarter either way, to find the games that are played with the phone
// held sideways (turn.py). Takes the path of a PNG file on every line, answers path, then `up`, `cw` and `ccw` as `score|words`,
// with tabs between. `ccw`: the text stands upright once the picture is turned against the clock. Needs macOS (Vision).
import Vision
import AppKit
let turns: [(String, CGImagePropertyOrientation)] = [("up", .up), ("cw", .right), ("ccw", .left)]
while let path = readLine() {
  autoreleasepool {
    guard let image = NSImage(contentsOfFile: path), let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { print("\(path)\tbad"); fflush(stdout); return }
    // The letters of a phone are few pixels high, and are read better large.
    let k = 3, w = cg.width * k, h = cg.height * k
    let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    c.interpolationQuality = .none; c.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h)); let large = c.makeImage()!
    let out = turns.map { name, side -> String in
      // The fast reader knows no text that is upside down, which tells the two ways apart.
      let ask = VNRecognizeTextRequest(); ask.recognitionLevel = .fast; ask.usesLanguageCorrection = false; ask.minimumTextHeight = 0.02
      try? VNImageRequestHandler(cgImage: large, orientation: side, options: [:]).perform([ask])
      var score = 0.0, words = [String]()
      for found in ask.results ?? [] {
        guard let best = found.topCandidates(1).first, best.confidence > 0.29 else { continue }
        let letters = best.string.filter { $0.isLetter }.count, box = found.boundingBox
        let wide = box.width * CGFloat(side == .up ? w : h), high = box.height * CGFloat(side == .up ? h : w)
        if letters >= 3 && wide > high * 1.2 { score += Double(letters) * Double(best.confidence); words.append(best.string) }
      }
      return "\(name)=\(String(format: "%.1f", score))|\(words.joined(separator: " / ").replacingOccurrences(of: "\t", with: " ").prefix(160))"
    }
    print("\(path)\t\(out.joined(separator: "\t"))"); fflush(stdout)
  }
}
