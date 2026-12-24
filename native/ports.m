// What a game asks of its host, done with what macOS has: the web by NSURLSession, sockets by
// Network.framework, files in a folder of the game's own, the camera by AVFoundation. The asks
// and their answers are listed in docs/ports.md. All of it runs on the main thread, where the
// emulator runs; work that waits (the network, the camera) comes back there before it answers.
// Bluetooth is not done here: see docs/ports.md.
#import <AVFoundation/AVFoundation.h>
#import <Cocoa/Cocoa.h>
#import <ImageIO/ImageIO.h>
#import <Network/Network.h>
#include "jasm.h"

enum { FAILED = -1, ABSENT = -2, DENIED = -3 };
enum { HTTP = 1, OPEN = 10, READ, WRITE, CLOSE, ACCEPT, STAT = 20, LOAD, SAVE, MAKE, DROP, LIST, MOVE, CUT, ROOM, MODE, CAM_ON = 30, CAM_SEE, CAM_SHOT, CAM_OFF };

static uint64_t game;
static NSString *drives;
static void answer(uint32_t ask, int32_t status, NSData *data) { if (ask) jm_answer(game, ask, status, data.bytes, data.length); }
static void say(uint32_t ask, int32_t status, NSString *s) { answer(ask, status, [s dataUsingEncoding:NSUTF8StringEncoding]); }

// The web. The name is `METHOD address`; the data is header lines, an empty line and the body.
// The answer is the status with a line of what it means, the headers, an empty line, the body.
static void web(uint32_t ask, NSString *name, NSData *data) {
  NSRange sp = [name rangeOfString:@" "];
  NSURL *url = sp.location == NSNotFound ? nil : [NSURL URLWithString:[name substringFromIndex:sp.location + 1]];
  if (!url) { say(ask, FAILED, @"bad address"); return; }
  NSMutableURLRequest *q = [NSMutableURLRequest requestWithURL:url];
  q.HTTPMethod = [name substringToIndex:sp.location];
  const uint8_t *b = data.bytes; NSUInteger n = data.length, at = 0;
  while (at < n) {
    NSUInteger end = at;
    while (end < n && b[end] != '\n') end++;
    if (end == at) { at++; break; }
    NSString *line = [[NSString alloc] initWithBytes:b + at length:end - at encoding:NSUTF8StringEncoding];
    NSRange c = [line rangeOfString:@":"];
    if (c.location != NSNotFound) [q setValue:[[line substringFromIndex:c.location + 1] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet] forHTTPHeaderField:[line substringToIndex:c.location]];
    at = end + 1;
  }
  if (at < n) q.HTTPBody = [data subdataWithRange:NSMakeRange(at, n - at)];
  [[NSURLSession.sharedSession dataTaskWithRequest:q completionHandler:^(NSData *body, NSURLResponse *r, NSError *e) {
    dispatch_async(dispatch_get_main_queue(), ^{
      NSHTTPURLResponse *h = (NSHTTPURLResponse *)r;
      if (e || ![h isKindOfClass:NSHTTPURLResponse.class]) { say(ask, FAILED, e.localizedDescription ?: @"no answer"); return; }
      NSMutableString *head = [NSMutableString stringWithFormat:@"%@\n", [NSHTTPURLResponse localizedStringForStatusCode:h.statusCode]];
      [h.allHeaderFields enumerateKeysAndObjectsUsingBlock:^(id k, id v, BOOL *stop) { [head appendFormat:@"%@: %@\n", k, v]; }];
      [head appendString:@"\n"];
      NSMutableData *out = [[head dataUsingEncoding:NSUTF8StringEncoding] mutableCopy];
      [out appendData:body];
      answer(ask, (int32_t)h.statusCode, out);
    });
  }] resume];
}

// Sockets. A handle names a connection or a listener; callers of a listener wait in `callers`
// until the game accepts them, and an ACCEPT with nobody there waits in `accepts`.
static NSMutableDictionary<NSNumber *, nw_connection_t> *conns;
static NSMutableDictionary<NSNumber *, nw_listener_t> *listeners;
static NSMutableDictionary<NSNumber *, NSMutableArray *> *callers;
static NSMutableDictionary<NSNumber *, NSNumber *> *accepts;
static int32_t handles;

static NSString *end_of(nw_endpoint_t e) {
  if (!e) return @"\n0";
  NSString *host = @"";
  if (nw_endpoint_get_type(e) == nw_endpoint_type_address) { char *s = nw_endpoint_copy_address_string(e); if (s) { host = @(s); free(s); } }
  else if (nw_endpoint_get_hostname(e)) host = @(nw_endpoint_get_hostname(e));
  return [NSString stringWithFormat:@"%@\n%d", host, nw_endpoint_get_port(e)];
}
/// The far address and port, then the near ones, a line each.
static NSString *sides(nw_connection_t c) {
  nw_path_t path = nw_connection_copy_current_path(c);
  nw_endpoint_t far = path ? nw_path_copy_effective_remote_endpoint(path) : nil, near = path ? nw_path_copy_effective_local_endpoint(path) : nil;
  return [NSString stringWithFormat:@"%@\n%@\n", end_of(far ?: nw_connection_copy_endpoint(c)), end_of(near)];
}
static NSString *why(nw_error_t e) {
  if (!e) return @"no connection";
  CFErrorRef c = nw_error_copy_cf_error(e);
  NSString *s = CFBridgingRelease(CFErrorCopyDescription(c));
  CFRelease(c);
  return s ?: @"no connection";
}
/// Starts a connection and tells once how it went. One that cannot get through is given up.
static void start(nw_connection_t c, void (^then)(BOOL ok, NSString *text)) {
  __block BOOL told = NO;
  nw_connection_set_queue(c, dispatch_get_main_queue());
  nw_connection_set_state_changed_handler(c, ^(nw_connection_state_t s, nw_error_t e) {
    if (told || s == nw_connection_state_preparing || s == nw_connection_state_invalid) return;
    told = YES;
    if (s == nw_connection_state_ready) { then(YES, nil); return; }
    NSString *text = why(e);
    if (s != nw_connection_state_cancelled) nw_connection_cancel(c);
    then(NO, text);
  });
  nw_connection_start(c);
}
static void accept_next(int32_t h) {
  NSMutableArray *q = callers[@(h)];
  NSNumber *waits = accepts[@(h)];
  if (!q.count || !waits) return;
  nw_connection_t c = q.firstObject;
  [q removeObjectAtIndex:0];
  [accepts removeObjectForKey:@(h)];
  conns[@(++handles)] = c;
  say(waits.unsignedIntValue, handles, sides(c));
}
static void sock_open(uint32_t ask, NSString *name) {
  BOOL tls = [name hasPrefix:@"ssl://"];
  NSString *rest = [name substringFromIndex:[name rangeOfString:@"://"].location + 3];
  NSRange semi = [rest rangeOfString:@";"], colon;
  if (semi.location != NSNotFound) rest = [rest substringToIndex:semi.location];
  colon = [rest rangeOfString:@":" options:NSBackwardsSearch];
  if (colon.location == NSNotFound) { say(ask, FAILED, @"no port"); return; }
  NSString *host = [rest substringToIndex:colon.location], *port = [rest substringFromIndex:colon.location + 1];
  nw_parameters_t p = nw_parameters_create_secure_tcp(tls ? NW_PARAMETERS_DEFAULT_CONFIGURATION : NW_PARAMETERS_DISABLE_PROTOCOL, NW_PARAMETERS_DEFAULT_CONFIGURATION);
  if (host.length) {
    nw_connection_t c = nw_connection_create(nw_endpoint_create_host(host.UTF8String, port.UTF8String), p);
    start(c, ^(BOOL ok, NSString *text) {
      if (!ok) { say(ask, FAILED, text); return; }
      conns[@(++handles)] = c;
      say(ask, handles, sides(c));
    });
    return;
  }
  // No host: it listens.
  nw_listener_t l = nw_listener_create_with_port(port.UTF8String, p);
  if (!l) { say(ask, FAILED, @"cannot listen"); return; }
  int32_t h = ++handles;
  listeners[@(h)] = l;
  callers[@(h)] = [NSMutableArray new];
  nw_listener_set_queue(l, dispatch_get_main_queue());
  nw_listener_set_new_connection_handler(l, ^(nw_connection_t c) {
    start(c, ^(BOOL ok, NSString *text) { if (ok && listeners[@(h)]) { [callers[@(h)] addObject:c]; accept_next(h); } });
  });
  __block BOOL told = NO;
  nw_listener_set_state_changed_handler(l, ^(nw_listener_state_t s, nw_error_t e) {
    if (told || (s != nw_listener_state_ready && s != nw_listener_state_failed)) return;
    told = YES;
    if (s == nw_listener_state_ready) { say(ask, h, [NSString stringWithFormat:@"\n0\n127.0.0.1\n%d\n", nw_listener_get_port(l)]); return; }
    [listeners removeObjectForKey:@(h)];
    say(ask, FAILED, why(e));
  });
  nw_listener_start(l);
}
static void sock(uint32_t ask, uint32_t what, int32_t a, int32_t b, NSData *data) {
  nw_connection_t c = conns[@(a)];
  if (what == ACCEPT) { if (listeners[@(a)]) { accepts[@(a)] = @(ask); accept_next(a); } else say(ask, FAILED, @"closed"); }
  else if (what == READ) {
    // Nothing more comes from a connection that is closed: that is an answer of no bytes.
    if (!c) { answer(ask, 0, nil); return; }
    nw_connection_receive(c, 1, MAX(b, 1), ^(dispatch_data_t content, nw_content_context_t x, bool complete, nw_error_t e) {
      NSData *d = (NSData *)content;
      answer(ask, (int32_t)d.length, d);
    });
  } else if (what == WRITE) {
    if (c) nw_connection_send(c, dispatch_data_create(data.bytes, data.length, nil, DISPATCH_DATA_DESTRUCTOR_DEFAULT), NW_CONNECTION_DEFAULT_MESSAGE_CONTEXT, false, ^(nw_error_t e) {});
  } else {
    // What was written goes out first, then the connection is closed.
    if (c) { nw_connection_send(c, NULL, NW_CONNECTION_FINAL_MESSAGE_CONTEXT, true, ^(nw_error_t e) { nw_connection_cancel(c); }); [conns removeObjectForKey:@(a)]; }
    nw_listener_t l = listeners[@(a)];
    if (l) {
      nw_listener_cancel(l);
      for (nw_connection_t w in callers[@(a)]) nw_connection_cancel(w);
      [listeners removeObjectForKey:@(a)]; [callers removeObjectForKey:@(a)];
      NSNumber *waits = accepts[@(a)];
      if (waits) { [accepts removeObjectForKey:@(a)]; say(waits.unsignedIntValue, FAILED, @"closed"); }
    }
  }
}

// Files. A drive is a folder under `drives`: `c:/saves/one.dat` lies in `c/saves/one.dat`.
static NSString *place(NSString *name) {
  NSMutableArray *parts = [NSMutableArray new];
  for (NSString *p in [name componentsSeparatedByString:@"/"]) {
    if ([p isEqual:@"."] || [p isEqual:@".."]) return nil;
    if (p.length) [parts addObject:p];
  }
  if (!parts.count) return nil;
  parts[0] = [parts[0] stringByReplacingOccurrencesOfString:@":" withString:@""];
  [NSFileManager.defaultManager createDirectoryAtPath:[drives stringByAppendingPathComponent:parts[0]] withIntermediateDirectories:YES attributes:nil error:nil];
  return [drives stringByAppendingPathComponent:[parts componentsJoinedByString:@"/"]];
}
static NSData *eight(uint64_t a, uint64_t b, int n) { uint64_t v[2] = { a, b }; return [NSData dataWithBytes:v length:n * 8]; }
static uint64_t weigh(NSString *dir, BOOL deep) {
  NSFileManager *fm = NSFileManager.defaultManager;
  uint64_t sum = 0;
  for (NSString *n in [fm contentsOfDirectoryAtPath:dir error:nil]) {
    NSString *p = [dir stringByAppendingPathComponent:n];
    NSDictionary *at = [fm attributesOfItemAtPath:p error:nil];
    if ([at[NSFileType] isEqual:NSFileTypeDirectory]) sum += deep ? weigh(p, YES) : 0; else sum += [at[NSFileSize] unsignedLongLongValue];
  }
  return sum;
}
static void file(uint32_t ask, uint32_t what, int32_t a, int32_t b, NSString *name, NSData *data) {
  NSFileManager *fm = NSFileManager.defaultManager;
  NSString *p = place(name);
  if (!p) { say(ask, FAILED, @"bad name"); return; }
  BOOL folder = NO, there = [fm fileExistsAtPath:p isDirectory:&folder];
  switch (what) {
    case STAT: {
      if (!there) { answer(ask, 0, nil); return; }
      NSDictionary *at = [fm attributesOfItemAtPath:p error:nil];
      answer(ask, folder ? 15 : 13, eight(folder ? 0 : [at[NSFileSize] unsignedLongLongValue], (uint64_t)([at[NSFileModificationDate] timeIntervalSince1970] * 1000), 2));
      return;
    }
    case LOAD:
      if (folder) say(ask, FAILED, @"Unable to open Stream on directory"); else if (!there) say(ask, ABSENT, @"no such file"); else answer(ask, 0, [NSData dataWithContentsOfFile:p]);
      return;
    case SAVE: case CUT: {
      if (folder || (what == CUT && !there)) { say(ask, there ? FAILED : ABSENT, @""); return; }
      if (!there && ![fm createFileAtPath:p contents:nil attributes:nil]) { say(ask, FAILED, @"Unable to write"); return; }
      NSFileHandle *h = [NSFileHandle fileHandleForWritingAtPath:p];
      uint64_t from = MAX(a, 0);
      if (what == CUT) [h truncateFileAtOffset:from];
      else {
        if ([h seekToEndOfFile] < from) [h truncateFileAtOffset:from];
        [h seekToFileOffset:from];
        [h writeData:data];
        if (b) [h truncateFileAtOffset:from + data.length];
      }
      [h closeFile];
      answer(ask, 0, nil);
      return;
    }
    case MAKE:
      if (there) say(ask, FAILED, @"File already exists");
      else if (a ? [fm createDirectoryAtPath:p withIntermediateDirectories:NO attributes:nil error:nil] : [fm createFileAtPath:p contents:nil attributes:nil]) answer(ask, 0, nil);
      else say(ask, ABSENT, @"Unable to create");
      return;
    case DROP:
      if (!there) say(ask, ABSENT, @"Unable to delete");
      else if (folder && [fm contentsOfDirectoryAtPath:p error:nil].count) say(ask, FAILED, @"Unable to delete"); // a folder with something in it stays
      else if ([fm removeItemAtPath:p error:nil]) answer(ask, 0, nil); else say(ask, FAILED, @"Unable to delete");
      return;
    case LIST: {
      if (!folder) { say(ask, FAILED, @"Not a directory"); return; }
      NSMutableString *out = [NSMutableString new];
      for (NSString *n in [[fm contentsOfDirectoryAtPath:p error:nil] sortedArrayUsingSelector:@selector(compare:)]) {
        BOOL dir = NO;
        if ([n hasPrefix:@"."] && !a) continue;
        [fm fileExistsAtPath:[p stringByAppendingPathComponent:n] isDirectory:&dir];
        [out appendFormat:@"%@%@\n", n, dir ? @"/" : @""];
      }
      say(ask, 0, out);
      return;
    }
    case MOVE: {
      NSString *to = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
      NSString *q = to.length && ![to containsString:@"/"] && ![to isEqual:@".."] && ![to isEqual:@"."] ? [[p stringByDeletingLastPathComponent] stringByAppendingPathComponent:to] : nil;
      if (!there) say(ask, ABSENT, @"Unable to rename");
      else if (!q || [fm fileExistsAtPath:q]) say(ask, FAILED, @"File already exists");
      else if ([fm moveItemAtPath:p toPath:q error:nil]) answer(ask, 0, nil); else say(ask, FAILED, @"Unable to rename");
      return;
    }
    case ROOM: {
      if (a >= 2) { answer(ask, 0, eight(folder ? weigh(p, a == 3) : 0, 0, 1)); return; }
      NSDictionary *disk = [fm attributesOfFileSystemForPath:drives error:nil];
      answer(ask, 0, eight([disk[a ? NSFileSystemSize : NSFileSystemFreeSize] unsignedLongLongValue], 0, 1));
      return;
    }
    default: answer(ask, 0, nil); // readable, writable, hidden: left as the disk has them
  }
}

// The camera. Pictures come on a queue of their own; the newest is kept, and whoever waits for
// one newer than it has seen is told on the main thread.
@interface Eye : NSObject <AVCaptureVideoDataOutputSampleBufferDelegate>
@end
@implementation Eye { @public AVCaptureSession *session; CVPixelBufferRef last; uint64_t count, seen; NSMutableArray *waiting; }
- (void)captureOutput:(AVCaptureOutput *)o didOutputSampleBuffer:(CMSampleBufferRef)s fromConnection:(AVCaptureConnection *)c {
  CVPixelBufferRef px = CMSampleBufferGetImageBuffer(s);
  if (!px) return;
  CVPixelBufferRetain(px);
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->last) CVPixelBufferRelease(self->last);
    self->last = px; self->count++;
    NSArray *all = self->waiting;
    self->waiting = [NSMutableArray new];
    for (void (^f)(void) in all) f();
  });
}
/// The newest picture as `w` by `h`, cut to fill that shape. The caller releases it.
- (CGContextRef)draw:(int)w by:(int)h {
  if (!last) return NULL;
  CVPixelBufferLockBaseAddress(last, kCVPixelBufferLock_ReadOnly);
  size_t sw = CVPixelBufferGetWidth(last), sh = CVPixelBufferGetHeight(last);
  CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
  CGBitmapInfo bgra = kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst;
  CGContextRef from = CGBitmapContextCreate(CVPixelBufferGetBaseAddress(last), sw, sh, 8, CVPixelBufferGetBytesPerRow(last), rgb, bgra);
  CGImageRef im = CGBitmapContextCreateImage(from);
  CGContextRef to = CGBitmapContextCreate(NULL, w, h, 8, w * 4, rgb, bgra);
  double k = MAX((double)w / sw, (double)h / sh);
  CGContextDrawImage(to, CGRectMake((w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k), im);
  CGImageRelease(im); CGContextRelease(from); CGColorSpaceRelease(rgb);
  CVPixelBufferUnlockBaseAddress(last, kCVPixelBufferLock_ReadOnly);
  return to;
}
@end
static Eye *eye;
static AVCaptureDevice *lens(void) { return [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo]; }
/// Turns the camera on, asking the user the first time, and says how it went: 0, or why not.
static void cam_on(void (^then)(int32_t status)) {
  if (eye) { then(0); return; }
  [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (eye) { then(0); return; }
      AVCaptureDevice *d = lens();
      AVCaptureDeviceInput *in = granted && d ? [AVCaptureDeviceInput deviceInputWithDevice:d error:nil] : nil;
      if (!in) { then(!granted ? DENIED : d ? FAILED : ABSENT); return; }
      Eye *e = [Eye new];
      e->waiting = [NSMutableArray new];
      e->session = [AVCaptureSession new];
      AVCaptureVideoDataOutput *out = [AVCaptureVideoDataOutput new];
      out.videoSettings = @{ (__bridge id)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA) };
      out.alwaysDiscardsLateVideoFrames = YES;
      [out setSampleBufferDelegate:e queue:dispatch_queue_create("jasm.camera", DISPATCH_QUEUE_SERIAL)];
      if (![e->session canAddInput:in] || ![e->session canAddOutput:out]) { then(FAILED); return; }
      [e->session addInput:in]; [e->session addOutput:out];
      eye = e;
      AVCaptureSession *s = e->session;
      dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ [s startRunning]; });
      then(0);
    });
  }];
}
static void camera(uint32_t ask, uint32_t what, int32_t a, int32_t b, NSString *name) {
  if (what == CAM_OFF) {
    if (!eye) return;
    [eye->session stopRunning];
    if (eye->last) CVPixelBufferRelease(eye->last);
    eye = nil;
    return;
  }
  cam_on(^(int32_t status) {
    if (status < 0) { answer(ask, status, nil); return; }
    if (what == CAM_ON) {
      CMVideoDimensions d = CMVideoFormatDescriptionGetDimensions(lens().activeFormat.formatDescription);
      uint32_t size[2] = { d.width, d.height };
      answer(ask, 0, [NSData dataWithBytes:size length:8]);
      return;
    }
    Eye *e = eye;
    void (^go)(void) = ^{
      if (eye != e) { answer(ask, FAILED, nil); return; }
      if (what == CAM_SEE) {
        // As many blue-first pixels as were asked for.
        CGContextRef c = a > 0 && b > 0 && a <= 4096 && b <= 4096 ? [e draw:a by:b] : NULL;
        e->seen = e->count;
        answer(ask, c ? 0 : FAILED, c ? [NSData dataWithBytes:CGBitmapContextGetData(c) length:(NSUInteger)a * b * 4] : nil);
        if (c) CGContextRelease(c);
        return;
      }
      // A photo: `encoding=jpeg&width=160&height=120`. With no size named it is the camera's
      // own brought down to fit 640 by 480, as a phone of the games' day gave.
      int w = 0, h = 0;
      BOOL jpeg = [name rangeOfString:@"jpeg" options:NSCaseInsensitiveSearch].location != NSNotFound || [name rangeOfString:@"jpg" options:NSCaseInsensitiveSearch].location != NSNotFound;
      for (NSString *part in [name componentsSeparatedByString:@"&"]) {
        if ([part hasPrefix:@"width="]) w = [part substringFromIndex:6].intValue;
        if ([part hasPrefix:@"height="]) h = [part substringFromIndex:7].intValue;
      }
      double sw = CVPixelBufferGetWidth(e->last), sh = CVPixelBufferGetHeight(e->last), fit = MIN(1, MIN(640 / sw, 480 / sh));
      CGContextRef c = [e draw:MIN(w > 0 ? w : (int)lround(sw * fit), 4096) by:MIN(h > 0 ? h : (int)lround(sh * fit), 4096)];
      CGImageRef im = c ? CGBitmapContextCreateImage(c) : NULL;
      NSMutableData *out = [NSMutableData new];
      CGImageDestinationRef dest = im ? CGImageDestinationCreateWithData((__bridge CFMutableDataRef)out, (__bridge CFStringRef)(jpeg ? @"public.jpeg" : @"public.png"), 1, NULL) : NULL;
      if (dest) { CGImageDestinationAddImage(dest, im, (__bridge CFDictionaryRef)@{ (__bridge id)kCGImageDestinationLossyCompressionQuality: @(0.9) }); }
      BOOL ok = dest && CGImageDestinationFinalize(dest);
      if (dest) CFRelease(dest);
      if (im) CGImageRelease(im);
      if (c) CGContextRelease(c);
      answer(ask, ok ? 0 : FAILED, ok ? out : nil);
    };
    // A viewfinder waits for a picture it has not shown; a photo only for there to be one.
    if (what == CAM_SEE ? e->count > e->seen : e->last != NULL) go(); else [e->waiting addObject:go];
  });
}

/// Tells the game what this host does for it. `name` names the folder its files are kept in.
void ports_open(uint64_t h, NSString *name) {
  game = h;
  conns = [NSMutableDictionary new]; listeners = [NSMutableDictionary new]; callers = [NSMutableDictionary new]; accepts = [NSMutableDictionary new];
  NSURL *base = [NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask][0];
  drives = [[[base URLByAppendingPathComponent:@"Bloody Jasm/files"] URLByAppendingPathComponent:name] path];
  jm_set(game, 3, 1 | 2 | 4 | (lens() ? 8 : 0));
}
/// Takes whatever the game has asked since the last call. Call it between steps of the game.
void ports_serve(void) {
  static uint8_t *buf; static size_t room;
  for (;;) {
    if (!jm_state(game, 9)) return;
    uint32_t n = jm_ask(game, buf, room);
    if (n > room) { room = n + 4096; buf = realloc(buf, room); continue; }
    if (n < 20) return;
    uint32_t w[5];
    memcpy(w, buf, 20);
    if (20 + (size_t)w[4] > n) return;
    NSString *name = [[NSString alloc] initWithBytes:buf + 20 length:w[4] encoding:NSUTF8StringEncoding] ?: @"";
    NSData *data = [NSData dataWithBytes:buf + 20 + w[4] length:n - 20 - w[4]];
    uint32_t ask = w[0], what = w[1];
    int32_t a = (int32_t)w[2], b = (int32_t)w[3];
    if (what == HTTP) web(ask, name, data);
    else if (what == OPEN) sock_open(ask, name);
    else if (what >= READ && what <= ACCEPT) sock(ask, what, a, b, data);
    else if (what >= STAT && what <= MODE) file(ask, what, a, b, name, data);
    else if (what >= CAM_ON && what <= CAM_OFF) camera(ask, what, a, b, name);
    else answer(ask, FAILED, nil);
  }
}
