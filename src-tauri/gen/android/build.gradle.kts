buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("com.android.tools.build:gradle:9.5.2")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.10")
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
    }
    // Saídas de build fora do OneDrive quando NP_ANDROID_BUILD_DIR estiver definida (scripts/android.mjs).
    System.getenv("NP_ANDROID_BUILD_DIR")?.let { layout.buildDirectory.set(file("$it/${project.name}")) }
}

tasks.register("clean").configure {
    delete("build")
}

