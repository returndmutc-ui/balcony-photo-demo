# Balcony Photo Demo

ESP32-S3 阳台照片接收演示。Python 接收端接收 JPEG，并在内存中保留最新照片。GitHub Pages 展示最近收到的照片。

- [手机热点联调及网页查看](hotspot_photo_demo/README.md)
- [照片接收服务](hotspot_photo_demo/receiver.py)
- [XIAO ESP32-S3 热点上传固件](camera_hotspot_upload/camera_hotspot_upload.ino)

Pages 使用 `main` 分支的 `/docs` 发布。同一热点内可使用支持本地网络访问权限的 Chrome 或 Edge 查看。跨网络查看时，填写另行部署的 HTTPS 接收端地址。
