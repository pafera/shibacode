// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "ManyDeps",
    name : "Override",
    dependencies: [
        package(url : "https://github.com/o/d00.git", from: "1.0.0"),
        .package(url: "https://github.com/o/d01", from: "1.0.0"),
        .package(url : "https://github.com/o/d02", from: "1.0.0"),
        package(url: "https://github.com/o/d03", from: "1.0.0"),
        .package(url : "https://github.com/o/d04.git", from: "1.0.0"),
        .package(url: "https://github.com/o/d05", from: "1.0.0"),
        package(url : "https://github.com/o/d06", from: "1.0.0"),
        .package(url: "https://github.com/o/d07", from: "1.0.0"),
        .package(url : "https://github.com/o/d08.git", from: "1.0.0"),
        package(url: "https://github.com/o/d09", from: "1.0.0"),
        .package(url : "https://github.com/o/d10", from: "1.0.0"),
        .package(url: "https://github.com/o/d11", from: "1.0.0"),
        .package(path: "../local"),
    ],
    targets: [
        .target(
            name: 'Core',
            dependencies: []),
    ]
)
