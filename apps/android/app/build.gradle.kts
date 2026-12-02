plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.hilt.android)
    alias(libs.plugins.ksp)
}

val devApiBaseUrl: String =
    (project.findProperty("VITALIQ_DEV_API_BASE_URL") as String?) ?: "http://10.0.2.2:3000"

val releaseApiBaseUrl: String? =
    ((project.findProperty("VITALIQ_RELEASE_API_BASE_URL") as String?)
        ?: System.getenv("VITALIQ_RELEASE_API_BASE_URL"))
        ?.trim()
        ?.takeIf { it.isNotEmpty() }

android {
    namespace = "com.vitaliq.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.vitaliq.app"
        minSdk = 28
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        debug {
            buildConfigField("String", "API_BASE_URL", "\"$devApiBaseUrl\"")
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            buildConfigField("String", "API_BASE_URL", "\"${releaseApiBaseUrl ?: ""}\"")
            manifestPlaceholders["usesCleartextTraffic"] = "false"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    kotlinOptions {
        jvmTarget = "21"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

gradle.taskGraph.whenReady {
    val hasReleaseTask = allTasks.any { it.name.contains("Release", ignoreCase = true) }
    if (hasReleaseTask) {
        val url = releaseApiBaseUrl
            ?: throw GradleException(
                "Missing VITALIQ_RELEASE_API_BASE_URL. Provide an explicit HTTPS URL via -PVITALIQ_RELEASE_API_BASE_URL=https://... or environment variable for release builds."
            )
        if (!url.startsWith("https://")) {
            throw GradleException(
                "Invalid VITALIQ_RELEASE_API_BASE_URL: release builds require an https:// URL."
            )
        }
    }
}

dependencies {
    implementation(project(":core:model"))
    implementation(project(":core:common"))
    implementation(project(":core:network"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.hilt.navigation.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)

    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
}
