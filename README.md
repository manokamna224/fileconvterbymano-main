# File Converter by Mano 📁

**Multi-format File Conversion Utility** — Convert between various file formats seamlessly with an intuitive web interface.

## Overview
File Converter by Mano is a web-based file conversion tool that allows users to convert files between multiple formats without installation. Whether you need to convert images, documents, audio, or video files, this tool provides a simple, fast, and reliable solution.

## ✨ Key Features
- ✅ **Multi-format Support** — Convert between 20+ file formats
- ✅ **Image Conversion** — JPG, PNG, GIF, WebP, BMP, SVG
- ✅ **Document Conversion** — PDF, DOC, DOCX, TXT, CSV
- ✅ **Audio Conversion** — MP3, WAV, OGG, FLAC, AAC
- ✅ **Video Conversion** — MP4, AVI, MOV, MKV (with proper backend support)
- ✅ **Batch Processing** — Convert multiple files at once
- ✅ **Drag & Drop Upload** — Easy file upload interface
- ✅ **Fast Processing** — Optimized conversion algorithms
- ✅ **No Registration Required** — Use immediately without signup
- ✅ **Responsive Design** — Works on desktop and mobile devices

## 🛠️ Tech Stack
- **Frontend:** JavaScript, HTML5, CSS3
- **Backend:** Node.js, Express
- **File Processing:** FFmpeg, ImageMagick, LibreOffice
- **Deployment:** Cloud hosting
- **API:** RESTful API

## 📋 Project Structure
```
fileconvterbymano/
├── public/
│   ├── index.html
│   ├── css/
│   │   └── style.css
│   ├── js/
│   │   └── app.js
│   └── images/
├── server/
│   ├── routes/
│   │   └── convert.js
│   ├── controllers/
│   │   └── conversionController.js
│   ├── middleware/
│   │   └── upload.js
│   ├── utils/
│   │   └── converter.js
│   └── server.js
├── uploads/                 # Temporary uploads
├── outputs/                 # Converted files
├── package.json
└── README.md
```

## 🚀 Getting Started

### Prerequisites
- Node.js 14+
- npm or yarn
- FFmpeg (for audio/video)
- ImageMagick (for images)

### Installation

1. **Clone the repository:**
```bash
git clone https://github.com/manokamna224/fileconvterbymano.git
cd fileconvterbymano
```

2. **Install Dependencies:**
```bash
npm install
```

3. **Install System Dependencies (Linux/Mac):**
```bash
# For Ubuntu/Debian
sudo apt-get install ffmpeg imagemagick libreoffice

# For macOS
brew install ffmpeg imagemagick libreoffice
```

4. **Create Environment File:**
```bash
cp .env.example .env
```

Edit `.env` with your configuration:
```
PORT=3000
NODE_ENV=development
MAX_FILE_SIZE=100MB
UPLOAD_TIMEOUT=300
```

5. **Start the Server:**
```bash
npm start
```

6. **Access the Application:**
- Open http://localhost:3000 in your browser

## 📖 Usage

### Web Interface
1. **Select File** — Click "Choose File" or drag & drop
2. **Choose Output Format** — Select desired format from dropdown
3. **Convert** — Click "Convert" button
4. **Download** — Automatically downloads converted file

### API Endpoint
```bash
POST /api/convert
Content-Type: multipart/form-data

Parameters:
- file: (binary file)
- inputFormat: (e.g., "jpg")
- outputFormat: (e.g., "png")
- quality: (1-100, optional)
```

Example cURL:
```bash
curl -X POST http://localhost:3000/api/convert \
  -F "file=@image.jpg" \
  -F "inputFormat=jpg" \
  -F "outputFormat=png"
```

## 🎯 Supported Formats

### Images
- JPG/JPEG, PNG, GIF, WebP, BMP, TIFF, SVG, ICO

### Documents
- PDF, DOC, DOCX, XLSX, PPT, PPTX, TXT, CSV, ODT

### Audio
- MP3, WAV, OGG, FLAC, AAC, OPUS, M4A

### Video
- MP4, AVI, MOV, MKV, FLV, WMV, 3GP

### Archives
- ZIP, RAR, 7Z, TAR, GZ

## 🔧 Configuration Options

### Image Conversion
```javascript
{
  quality: 85,              // 1-100
  width: 1920,              // Optional resize
  height: 1080,
  format: 'png'
}
```

### Audio Conversion
```javascript
{
  bitrate: '320k',          // Audio quality
  sampleRate: 44100,        // Hz
  channels: 2               // Stereo/Mono
}
```

### Video Conversion
```javascript
{
  quality: '720p',          // Resolution
  bitrate: '5000k',         // Video bitrate
  fps: 30,                  // Frames per second
  codec: 'h264'             // Video codec
}
```

## 🎓 Interview Talking Points
- **File Format Understanding** — MIME types, codecs, containers
- **Streaming & Processing** — Handling large files efficiently
- **System Integration** — Working with FFmpeg, ImageMagick
- **Error Handling** — Validation, timeout management
- **Security** — File upload security, malware scanning
- **Performance Optimization** — Caching, worker processes
- **REST API Design** — Proper endpoint design, error responses
- **Concurrent Processing** — Handling multiple conversions

## 🔐 Security Features
- ✅ File type validation
- ✅ File size limits
- ✅ Virus scanning (optional)
- ✅ Automatic cleanup of old files
- ✅ Rate limiting
- ✅ Secure temporary storage

## 📊 Performance
- Average conversion time: 2-5 seconds (depends on file size)
- Supported concurrent uploads: 10+
- Maximum file size: 100MB (configurable)
- Cleanup: Automatic after 24 hours

## 🚨 Error Handling
The API returns proper HTTP status codes:
- `200` — Successful conversion
- `400` — Bad request (invalid format)
- `413` — File too large
- `415` — Unsupported media type
- `500` — Server error

## 🧪 Testing
```bash
npm test
```

## 📦 Dependencies
```json
{
  "express": "^4.18.0",
  "multer": "^1.4.5",
  "fluent-ffmpeg": "^2.1.2",
  "imagemagick": "^0.1.3",
  "dotenv": "^16.0.0",
  "cors": "^2.8.5"
}
```

## 🤝 Contributing
Contributions are welcome! Steps:
1. Fork the repository
2. Create feature branch (`git checkout -b feature/NewFormat`)
3. Commit changes (`git commit -m 'Add NewFormat support'`)
4. Push to branch (`git push origin feature/NewFormat`)
5. Open Pull Request

## 🐛 Known Issues & Limitations
- Large video files (>500MB) may take longer
- Some formats require additional system libraries
- Browser file upload limit varies by browser

## 📄 License
This project is open source and available under the MIT License.

## 👤 Author
**Manokamna** — [@manokamna224](https://github.com/manokamna224)

---

⭐ If you find this project useful, please consider giving it a star!

For questions, issues, or feature requests, reach out at manokamna8093@gmail.com
