// Draws the app icon: the MStudy wordmark, a yellow M and white "Study", on the site's dark blue.
// Colors are the dark theme's --bg, --accent and --ink in src/styles.css.
// Run on a Mac: swift make-icon.swift <font.ttf> <out.png>
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

let arguments = CommandLine.arguments
guard arguments.count == 3,
      let descriptors = CTFontManagerCreateFontDescriptorsFromURL(URL(fileURLWithPath: arguments[1]) as CFURL) as? [CTFontDescriptor],
      let descriptor = descriptors.first else {
    fatalError("usage: swift make-icon.swift <font.ttf> <out.png>")
}

func color(_ hex: UInt32) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}
let background = color(0x0f1724), yellow = color(0xf7ec85), white = color(0xedf2f8)

let size = 1024
let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(background)
context.fill(CGRect(x: 0, y: 0, width: size, height: size))

// Same as the site's wordmark: one weight and size for both parts, letters pulled in by 3%.
func wordmark(_ fontSize: CGFloat) -> CTLine {
    let font = CTFontCreateWithFontDescriptor(descriptor, fontSize, nil)
    let text = NSMutableAttributedString()
    for (part, fill) in [("M", yellow), ("Study", white)] {
        text.append(NSAttributedString(string: part, attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): fill,
            NSAttributedString.Key(kCTKernAttributeName as String): -0.03 * fontSize,
        ]))
    }
    return CTLineCreateWithAttributedString(text)
}

// Fit the wordmark to 76% of the width, centered on its visible letters.
let probe = CTLineGetImageBounds(wordmark(100), context)
let line = wordmark(100 * CGFloat(size) * 0.76 / probe.width)
let ink = CTLineGetImageBounds(line, context)
context.textPosition = CGPoint(x: (CGFloat(size) - ink.width) / 2 - ink.minX,
                               y: (CGFloat(size) - ink.height) / 2 - ink.minY)
CTLineDraw(line, context)

let output = CGImageDestinationCreateWithURL(URL(fileURLWithPath: arguments[2]) as CFURL,
                                             UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(output, context.makeImage()!, nil)
guard CGImageDestinationFinalize(output) else { fatalError("could not write \(arguments[2])") }
