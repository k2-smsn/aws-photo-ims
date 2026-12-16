# CLOUDFRONT
# One HTTPS address for everything. The default behavior serves the React build from S3, with a function that
# sends app routes such as `/bookings/12` to `index.html`. `/api/*` goes to the EC2 instance uncached, with
# cookies, query strings and every header except Host. `/api/catalog/*` is the one API path CloudFront may cache,
# because it is public and the same for everyone.

# ORIGIN SECRET
# The security group admits CloudFront's shared addresses, which every CloudFront distribution uses, so the address
# alone cannot tell this distribution from someone else's that points at the instance. This distribution adds an
# `X-Origin-Verify` header with a random value to every request it sends to the API, replacing any header of that
# name a visitor sends, and Nginx refuses requests without it. The value lives in Terraform state and Parameter
# Store, never in git; `infra/ec2/deploy.sh` writes it into the Nginx config.

resource "random_password" "origin_verify" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "origin_verify" {
  name  = "/${var.project}/origin/verify-header"
  type  = "SecureString"
  value = random_password.origin_verify.result
}

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_origin_request_policy" "all_except_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

# PUBLIC API ANSWERS
# Caches only what the API marks with `s-maxage`, keyed on the query string. Cookies and headers are left out of the
# key and are not sent, so a cached answer can never belong to one visitor.
resource "aws_cloudfront_cache_policy" "public_api" {
  name        = "${var.project}-public-api"
  min_ttl     = 0
  default_ttl = 0
  max_ttl     = 300

  parameters_in_cache_key_and_forwarded_to_origin {
    enable_accept_encoding_brotli = true
    enable_accept_encoding_gzip   = true

    cookies_config {
      cookie_behavior = "none"
    }
    headers_config {
      header_behavior = "none"
    }
    query_strings_config {
      query_string_behavior = "all"
    }
  }
}

resource "aws_cloudfront_origin_access_control" "frontend" {
  name                              = "${var.project}-frontend"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_function" "spa_routes" {
  name    = "${var.project}-spa-routes"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = file("${path.module}/spa-routes.js")
}

# SECURITY HEADERS
# Helmet sets these on API answers; this policy sets them on the app itself, which S3 serves. The content security
# policy allows only the site's own scripts, styles, fonts and images. Its connect-src also allows the media bucket,
# because the browser uploads delivery files there with presigned URLs. PayMongo checkout and file downloads are
# page navigations, which the policy does not limit. Permissions-Policy turns off browser features the app never
# uses, and Cross-Origin-Opener-Policy keeps a page opened from another site from reaching back into this one.
resource "aws_cloudfront_response_headers_policy" "security" {
  name = "${var.project}-security-headers"

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = true
      override                   = true
    }

    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "DENY"
      override     = true
    }

    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }

    content_security_policy {
      content_security_policy = join("; ", [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self' https://${aws_s3_bucket.media.bucket_regional_domain_name}",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ])
      override = true
    }
  }

  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
      override = true
    }
    items {
      header   = "Cross-Origin-Opener-Policy"
      value    = "same-origin"
      override = true
    }
  }
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  comment             = "${var.project} site and API"
  default_root_object = "index.html"
  price_class         = "PriceClass_200"

  origin {
    origin_id                = "frontend"
    domain_name              = aws_s3_bucket.frontend.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.frontend.id
  }

  origin {
    origin_id   = "api"
    domain_name = aws_eip.api.public_dns

    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origin_verify.result
    }

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      origin_read_timeout    = 60
      # Keeps the connection to the API server open between requests for a minute instead of five seconds, so a
      # visitor who pauses does not wait for a new connection across the ocean on the next click.
      origin_keepalive_timeout = 60
    }
  }

  default_cache_behavior {
    target_origin_id           = "frontend"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.security.id
    compress                   = true

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.spa_routes.arn
    }
  }

  ordered_cache_behavior {
    path_pattern           = "/api/catalog/*"
    target_origin_id       = "api"
    viewer_protocol_policy = "https-only"
    allowed_methods        = ["GET", "HEAD", "OPTIONS"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = aws_cloudfront_cache_policy.public_api.id
    compress               = true
  }

  ordered_cache_behavior {
    path_pattern             = "/api/*"
    target_origin_id         = "api"
    viewer_protocol_policy   = "https-only"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_except_host.id
    compress                 = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
